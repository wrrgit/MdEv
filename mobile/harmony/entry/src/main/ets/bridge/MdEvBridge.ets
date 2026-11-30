/**
 * MdEv JSBridge for HarmonyOS (contract: mobile/docs/JSBRIDGE.md v1.0).
 *
 * Only one method is injected into the local Web page:
 *   window.MdEvBridgeNative.invoke(method, argsJson, callbackId): void
 * Every invocation is finished by exactly one call to:
 *   window.__MdEvBridgeCallback(callbackId, resultJson)
 *
 * javaScriptProxy methods must return void synchronously, so `invoke` only
 * schedules work; the actual result is delivered through WebViewController
 * .runJavaScript() on the UI thread (async continuations of an invoke that
 * started on the UI thread are dispatched on that same UI thread).
 */

import fs from '@ohos.file.fs';
import picker from '@ohos.file.picker';
import fileUri from '@ohos.file.fileuri';
import preferences from '@ohos.data.preferences';
import promptAction from '@ohos.promptAction';
import { buffer } from '@kit.ArkTS';
import webview from '@ohos.web.webview';
import common from '@ohos.app.ability.common';
import Want from '@ohos.app.ability.Want';

interface BridgeResult {
  success: boolean;
  data?: Object | string | number | boolean | null;
  error?: string;
}

interface PathData {
  path: string;
  name: string;
}

interface TextData {
  content: string;
  size: number;
}

interface ReadData {
  content: string;
  name: string;
  size: number;
}

interface WriteData {
  path: string;
  size: number;
}

interface PickFileData {
  path: string;
  name: string;
  content: string;
}

interface FileEntryData {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modified: number;
}

interface ListData {
  entries: FileEntryData[];
}

interface ExportData {
  path: string;
}

const PREF_NAME: string = 'mdev_settings';
const KEY_SETTINGS: string = 'settings';
const COPY_CHUNK_SIZE: number = 64 * 1024;

export class MdEvBridge {
  private controller: webview.WebviewController | null = null;
  private context: common.UIAbilityContext | null = null;
  private filesDir: string = '';
  private cacheDir: string = '';
  private docsDir: string = '';
  private importDir: string = '';
  // Directories returned by pickDirectory are accessible via the picker grant.
  private authorizedDirs: string[] = [];

  bind(controller: webview.WebviewController, context: common.UIAbilityContext): void {
    this.controller = controller;
    this.context = context;
    this.filesDir = context.filesDir;
    this.cacheDir = context.cacheDir;
    this.docsDir = this.filesDir + '/documents';
    this.importDir = this.docsDir + '/imported';
    try {
      this.ensureDir(this.docsDir);
      this.ensureDir(this.importDir);
    } catch (err) {
      // Creation will be retried lazily by the write operations.
    }
  }

  // ------------------------------------------------------------------
  // Injected entry point. Must stay synchronous and return void.
  // ------------------------------------------------------------------
  invoke(method: string, argsJson: string, callbackId: string): void {
    let done: boolean = false;
    const finish: (r: BridgeResult) => void = (r: BridgeResult): void => {
      if (done) {
        return;
      }
      done = true;
      this.dispatch(callbackId, r);
    };

    this.execute(method, argsJson).then(
      (r: BridgeResult) => { finish(r); },
      (err: Error) => { finish(this.fail('io_error')); }
    );
  }

  private dispatch(callbackId: string, result: BridgeResult): void {
    const controller: webview.WebviewController | null = this.controller;
    if (controller === null) {
      return;
    }
    const resultJson: string = JSON.stringify(result);
    const script: string = "window.__MdEvBridgeCallback('" + this.jsStringLiteral(callbackId) +
      "', " + resultJson + ")";
    try {
      controller.runJavaScript(script);
    } catch (err) {
      // Web may have been destroyed; the one-shot guard is already consumed.
    }
  }

  /** Escape a callback id before embedding it into a JS single-quoted string. */
  private jsStringLiteral(value: string): string {
    let out: string = '';
    for (let i = 0; i < value.length; i++) {
      const c: string = value.charAt(i);
      if (c === '\\') {
        out += '\\\\';
      } else if (c === "'") {
        out += "\\'";
      } else if (c === '\n') {
        out += '\\n';
      } else if (c === '\r') {
        out += '\\r';
      } else if (c === '\u2028') {
        out += '\\u2028';
      } else if (c === '\u2029') {
        out += '\\u2029';
      } else {
        out += c;
      }
    }
    return out;
  }

  private ok(data?: Object | string | number | boolean | null): BridgeResult {
    const result: BridgeResult = { success: true };
    if (data !== undefined) {
      result.data = data;
    }
    return result;
  }

  private fail(code: string): BridgeResult {
    const result: BridgeResult = { success: false, error: code };
    return result;
  }

  // ------------------------------------------------------------------
  // Method dispatch
  // ------------------------------------------------------------------
  private async execute(method: string, argsJson: string): Promise<BridgeResult> {
    if (this.context === null) {
      return this.fail('io_error');
    }
    const ctx: common.UIAbilityContext = this.context;

    let args: Record<string, Object>;
    try {
      args = JSON.parse(argsJson) as Record<string, Object>;
      if (args === null || typeof args !== 'object') {
        return this.fail('invalid_path');
      }
    } catch (err) {
      return this.fail('invalid_path');
    }

    switch (method) {
      case 'getPlatform':
        return this.ok('harmony');

      case 'getDocumentsDir': {
        const data: PathData = { path: this.docsDir, name: 'documents' };
        return this.ok(data);
      }

      case 'readFile': {
        const p: string | null = this.normalize(this.getString(args, 'path'));
        if (p === null) {
          return this.fail('invalid_path');
        }
        if (!this.exists(p)) {
          return this.fail('file_not_found');
        }
        const text: TextData | null = this.decodeText(p);
        if (text === null) {
          return this.fail('unsupported_type');
        }
        const data: ReadData = {
          content: text.content,
          name: this.basename(p),
          size: text.size
        };
        return this.ok(data);
      }

      case 'writeFile': {
        const p: string | null = this.normalize(this.getString(args, 'path'));
        if (p === null) {
          return this.fail('invalid_path');
        }
        return this.writeAtomic(p, this.getString(args, 'content'));
      }

      case 'createFile': {
        const name: string = this.getString(args, 'name');
        if (!this.isValidFileName(name)) {
          return this.fail('invalid_path');
        }
        const parent: string | null = this.normalize(this.getString(args, 'parentPath'));
        if (parent === null) {
          return this.fail('invalid_path');
        }
        const p: string = parent + '/' + name;
        if (this.exists(p)) {
          return this.fail('already_exists');
        }
        const written: BridgeResult = this.writeAtomic(p, this.getString(args, 'content'));
        if (!written.success) {
          return written;
        }
        const data: PathData = { path: p, name: name };
        return this.ok(data);
      }

      case 'pickFile': {
        const exts: string[] = this.getStringArray(args, 'extensions');
        const filters: string[] = [];
        for (let i = 0; i < exts.length; i++) {
          let ext: string = exts[i];
          if (ext.length === 0) {
            continue;
          }
          if (!ext.startsWith('.')) {
            ext = '.' + ext;
          }
          filters.push(ext);
        }
        try {
          const options: picker.DocumentSelectOptions = new picker.DocumentSelectOptions();
          options.maxSelectNumber = 1;
          if (filters.length > 0) {
            options.fileSuffixFilters = filters;
          }
          const docPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(ctx as common.Context);
          const uris: string[] = await docPicker.select(options);
          if (uris.length === 0) {
            return this.ok(null);
          }
          const imported: PathData = await this.copyUriToSandbox(uris[0], this.importDir);
          const text: TextData | null = this.decodeText(imported.path);
          const data: PickFileData = {
            path: imported.path,
            name: imported.name,
            content: text === null ? '' : text.content
          };
          return this.ok(data);
        } catch (err) {
          // Dismissed picker / transient grant failure is reported as cancel.
          return this.ok(null);
        }
      }

      case 'pickDirectory': {
        try {
          const options: picker.DocumentSelectOptions = new picker.DocumentSelectOptions();
          options.selectMode = picker.DocumentSelectMode.FOLDER;
          const dirPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(ctx as common.Context);
          const uris: string[] = await dirPicker.select(options);
          if (uris.length === 0) {
            return this.ok(null);
          }
          const p: string = this.canonicalize(new fileUri.FileUri(uris[0]).path);
          if (p.length <= 1) {
            return this.ok(null);
          }
          this.rememberDir(p);
          const data: PathData = { path: p, name: this.basename(p) };
          return this.ok(data);
        } catch (err) {
          return this.ok(null);
        }
      }

      case 'listDirectory': {
        const p: string | null = this.normalize(this.getString(args, 'path'));
        if (p === null) {
          return this.fail('invalid_path');
        }
        if (!this.exists(p)) {
          return this.fail('file_not_found');
        }
        try {
          const names: string[] = fs.listFileSync(p);
          const entries: FileEntryData[] = [];
          for (let i = 0; i < names.length; i++) {
            const name: string = names[i];
            if (name.startsWith('.')) {
              continue;
            }
            const full: string = p + '/' + name;
            const st: fs.Stat = fs.statSync(full);
            const isDir: boolean = st.isDirectory();
            const entry: FileEntryData = {
              name: name,
              path: full,
              isDirectory: isDir,
              size: isDir ? 0 : st.size,
              modified: st.mtime
            };
            entries.push(entry);
          }
          entries.sort((a: FileEntryData, b: FileEntryData): number => {
            if (a.isDirectory !== b.isDirectory) {
              return a.isDirectory ? -1 : 1;
            }
            if (a.name === b.name) {
              return 0;
            }
            return a.name < b.name ? -1 : 1;
          });
          const data: ListData = { entries: entries };
          return this.ok(data);
        } catch (err) {
          return this.fail('io_error');
        }
      }

      case 'getSettings': {
        try {
          const options: preferences.Options = { name: PREF_NAME };
          const prefs: preferences.Preferences = await preferences.getPreferences(ctx, options);
          const raw: string = prefs.getSync(KEY_SETTINGS, '') as string;
          let settings: Record<string, Object> = {};
          if (raw.length > 0) {
            try {
              settings = JSON.parse(raw) as Record<string, Object>;
            } catch (err) {
              settings = {};
            }
          }
          return this.ok(settings);
        } catch (err) {
          return this.fail('io_error');
        }
      }

      case 'setSettings': {
        const settings: Record<string, Object> | undefined = this.getObject(args, 'settings');
        if (settings === undefined) {
          return this.fail('invalid_path');
        }
        try {
          const options: preferences.Options = { name: PREF_NAME };
          const prefs: preferences.Preferences = await preferences.getPreferences(ctx, options);
          await prefs.put(KEY_SETTINGS, JSON.stringify(settings));
          await prefs.flush();
          const data: Record<string, Object> = {};
          return this.ok(data);
        } catch (err) {
          return this.fail('io_error');
        }
      }

      case 'exportFile': {
        const name: string = this.getString(args, 'name');
        const content: string = this.getString(args, 'content');
        let mime: string = this.getString(args, 'mime');
        if (mime.length === 0) {
          mime = 'text/markdown';
        }
        if (name.length === 0) {
          return this.fail('invalid_path');
        }
        try {
          const options: picker.DocumentSaveOptions = new picker.DocumentSaveOptions();
          options.newFileNames = [name];
          // To write directly into the public Download folder instead of asking
          // the user for a location, set:
          //   options.pickerMode = picker.DocumentPickerMode.DOWNLOAD;
          if (mime.indexOf('markdown') >= 0) {
            options.fileSuffixChoices = ['.md'];
          } else if (mime.indexOf('plain') >= 0) {
            options.fileSuffixChoices = ['.txt'];
          }
          const docPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(ctx as common.Context);
          const uris: string[] = await docPicker.save(options);
          if (uris.length === 0) {
            return this.ok(null);
          }
          const uri: string = uris[0];
          const file: fs.File = fs.openSync(uri, fs.OpenMode.READ_WRITE | fs.OpenMode.TRUNC);
          try {
            fs.writeSync(file.fd, content);
          } finally {
            fs.closeSync(file);
          }
          let path: string = uri;
          try {
            const converted: string = new fileUri.FileUri(uri).path;
            if (converted.length > 0) {
              path = converted;
            }
          } catch (err) {
            // Keep the URI when it cannot be converted to a path.
          }
          const data: ExportData = { path: path };
          return this.ok(data);
        } catch (err) {
          return this.ok(null);
        }
      }

      case 'showToast': {
        try {
          promptAction.showToast({ message: this.getString(args, 'message'), duration: 2000 });
          const data: Record<string, Object> = {};
          return this.ok(data);
        } catch (err) {
          return this.fail('io_error');
        }
      }

      case 'openExternal': {
        const url: string = this.getString(args, 'url');
        const lower: string = url.toLowerCase();
        if (!lower.startsWith('http://') && !lower.startsWith('https://')) {
          return this.fail('invalid_url');
        }
        try {
          const want: Want = {
            uri: url,
            action: 'ohos.want.action.viewData',
            entities: ['entity.system.browsable'],
            type: 'text/plain'
          };
          await ctx.startAbility(want);
          const data: Record<string, Object> = {};
          return this.ok(data);
        } catch (err) {
          return this.fail('permission_denied');
        }
      }

      default:
        return this.fail('unsupported_method');
    }
  }

  // ------------------------------------------------------------------
  // Argument helpers (no `any`; JSON.parse results are asserted to types)
  // ------------------------------------------------------------------
  private getString(args: Record<string, Object>, key: string): string {
    const value: Object = args[key];
    if (typeof value === 'string') {
      return value as string;
    }
    return '';
  }

  private getStringArray(args: Record<string, Object>, key: string): string[] {
    const value: Object = args[key];
    if (Array.isArray(value)) {
      const raw: Object[] = value as Object[];
      const out: string[] = [];
      for (let i = 0; i < raw.length; i++) {
        const item: Object = raw[i];
        if (typeof item === 'string') {
          out.push(item as string);
        }
      }
      return out;
    }
    return [];
  }

  private getObject(args: Record<string, Object>, key: string): Record<string, Object> | undefined {
    const value: Object = args[key];
    if (typeof value === 'object' && value !== null) {
      return value as Record<string, Object>;
    }
    return undefined;
  }

  // ------------------------------------------------------------------
  // Path helpers
  // ------------------------------------------------------------------
  /** Resolve an H5-supplied path inside the sandbox; null means invalid_path. */
  private normalize(input: string): string | null {
    if (input.length === 0 || input.indexOf('\u0000') >= 0) {
      return null;
    }
    const segments: string[] = input.split('/');
    for (let i = 0; i < segments.length; i++) {
      if (segments[i] === '..') {
        return null;
      }
    }
    const absolute: string = input.startsWith('/') ? input : this.docsDir + '/' + input;
    const resolved: string = this.canonicalize(absolute);
    if (this.isUnder(resolved, this.filesDir) || this.isUnder(resolved, this.cacheDir)) {
      return resolved;
    }
    for (let i = 0; i < this.authorizedDirs.length; i++) {
      if (this.isUnder(resolved, this.authorizedDirs[i])) {
        return resolved;
      }
    }
    return null;
  }

  private canonicalize(input: string): string {
    const parts: string[] = input.split('/');
    const out: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part: string = parts[i];
      if (part.length === 0 || part === '.') {
        continue;
      }
      if (part === '..') {
        if (out.length > 0) {
          out.pop();
        }
        continue;
      }
      out.push(part);
    }
    return '/' + out.join('/');
  }

  private isUnder(path: string, root: string): boolean {
    if (root.length === 0) {
      return false;
    }
    const base: string = root.endsWith('/') ? root.substring(0, root.length - 1) : root;
    return path === base || path.startsWith(base + '/');
  }

  private rememberDir(dir: string): void {
    for (let i = 0; i < this.authorizedDirs.length; i++) {
      if (this.authorizedDirs[i] === dir) {
        return;
      }
    }
    this.authorizedDirs.push(dir);
  }

  private isValidFileName(name: string): boolean {
    if (name.length === 0 || name === '.' || name === '..') {
      return false;
    }
    if (name.indexOf('/') >= 0 || name.indexOf('\\') >= 0 || name.indexOf('\u0000') >= 0) {
      return false;
    }
    return true;
  }

  private dirname(path: string): string {
    const i: number = path.lastIndexOf('/');
    return i > 0 ? path.substring(0, i) : '/';
  }

  private basename(path: string): string {
    const i: number = path.lastIndexOf('/');
    return i >= 0 ? path.substring(i + 1) : path;
  }

  private exists(path: string): boolean {
    try {
      return fs.accessSync(path);
    } catch (err) {
      return false;
    }
  }

  private ensureDir(dir: string): void {
    if (!this.exists(dir)) {
      fs.mkdirSync(dir, true);
    }
  }

  // ------------------------------------------------------------------
  // File helpers
  // ------------------------------------------------------------------
  /** UTF-8 text only. Returns null for binary/invalid data or IO failure. */
  private decodeText(path: string): TextData | null {
    let file: fs.File | null = null;
    try {
      const st: fs.Stat = fs.statSync(path);
      file = fs.openSync(path, fs.OpenMode.READ_ONLY);
      const buf: ArrayBuffer = new ArrayBuffer(st.size);
      const readLen: number = fs.readSync(file.fd, buf, { offset: 0, length: st.size });
      const bytes: Uint8Array = new Uint8Array(buf, 0, readLen);
      for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] === 0) {
          return null;
        }
      }
      const text: string = buffer.from(buf, 0, readLen).toString('utf-8');
      if (text.indexOf('\uFFFD') >= 0) {
        return null;
      }
      const data: TextData = { content: text, size: readLen };
      return data;
    } catch (err) {
      return null;
    } finally {
      if (file !== null) {
        try {
          fs.closeSync(file);
        } catch (e) {
          // Ignore close errors.
        }
      }
    }
  }

  /** Write to a temp file in the same directory, then atomic rename. */
  private writeAtomic(path: string, content: string): BridgeResult {
    const parent: string = this.dirname(path);
    try {
      this.ensureDir(parent);
    } catch (err) {
      return this.fail('io_error');
    }
    const tmp: string = path + '.tmp.' + Date.now().toString();
    let file: fs.File | null = null;
    try {
      file = fs.openSync(tmp, fs.OpenMode.WRITE_ONLY | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
      const size: number = fs.writeSync(file.fd, content);
      fs.closeSync(file);
      file = null;
      fs.renameSync(tmp, path);
      const data: WriteData = { path: path, size: size };
      return this.ok(data);
    } catch (err) {
      try {
        if (this.exists(tmp)) {
          fs.unlinkSync(tmp);
        }
      } catch (e) {
        // Ignore cleanup errors.
      }
      return this.fail('io_error');
    } finally {
      if (file !== null) {
        try {
          fs.closeSync(file);
        } catch (e) {
          // Ignore close errors.
        }
      }
    }
  }

  /** Copy a picker URI into the sandbox so it can be reopened later. */
  private async copyUriToSandbox(uri: string, destDir: string): Promise<PathData> {
    let name: string = 'picked.md';
    try {
      name = new fileUri.FileUri(uri).name;
    } catch (err) {
      // Keep the default name.
    }
    if (name.length === 0) {
      name = 'picked.md';
    }
    this.ensureDir(destDir);

    let dest: string = destDir + '/' + name;
    let counter: number = 1;
    while (this.exists(dest)) {
      const dot: number = name.lastIndexOf('.');
      const base: string = dot > 0 ? name.substring(0, dot) : name;
      const ext: string = dot > 0 ? name.substring(dot) : '';
      dest = destDir + '/' + base + '_' + counter.toString() + ext;
      counter++;
    }

    const source: fs.File = fs.openSync(uri, fs.OpenMode.READ_ONLY);
    const target: fs.File = fs.openSync(dest, fs.OpenMode.WRITE_ONLY | fs.OpenMode.CREATE | fs.OpenMode.TRUNC);
    try {
      const buf: ArrayBuffer = new ArrayBuffer(COPY_CHUNK_SIZE);
      let readLen: number = fs.readSync(source.fd, buf, { offset: 0, length: buf.byteLength });
      while (readLen > 0) {
        fs.writeSync(target.fd, buf, { offset: 0, length: readLen });
        readLen = fs.readSync(source.fd, buf, { offset: 0, length: buf.byteLength });
      }
    } finally {
      try {
        fs.closeSync(source);
      } catch (e) {
        // Ignore close errors.
      }
      try {
        fs.closeSync(target);
      } catch (e) {
        // Ignore close errors.
      }
    }
    const data: PathData = { path: dest, name: this.basename(dest) };
    return data;
  }
}
