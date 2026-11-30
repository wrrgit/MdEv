import webview from '@ohos.web.webview';
import common from '@ohos.app.ability.common';
import { MdEvBridge } from '../bridge/MdEvBridge';

@Entry
@Component
struct Index {
  private webController: webview.WebviewController = new webview.WebviewController();
  private bridge: MdEvBridge = new MdEvBridge();

  aboutToAppear(): void {
    const context: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
    this.bridge.bind(this.webController, context);
  }

  build() {
    Column() {
      Web({
        src: $rawfile('index.html'),
        controller: this.webController
      })
        // Contract: only one injected object, one synchronous void method.
        .javaScriptProxy({
          object: this.bridge,
          name: 'MdEvBridgeNative',
          methodList: ['invoke'],
          controller: this.webController
        })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .width('100%')
        .height('100%')
    }
    .width('100%')
    .height('100%')
    // Fill the whole safe area (status bar / navigation bar edges).
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
  }

  onBackPress(): boolean {
    try {
      if (this.webController.accessBackward()) {
        this.webController.backward();
        return true;
      }
    } catch (err) {
      // Controller may not be attached yet; let the system handle back.
      return false;
    }
    return false;
  }
}
