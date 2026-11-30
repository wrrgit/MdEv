import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { installBridge } from './bridge/index.js'
import { installMobileApi } from './api/mobileApi.js'
import './styles/main.css'

// Exposes window.MdEvBridge before any component calls invoke().
installBridge()
// Installs the tauri-spike-compatible window.api on top of the JSBridge backend.
// installMobileApi() is idempotent (mobileApi.js also self-installs at module load).
installMobileApi()

createApp(App).use(createPinia()).mount('#app')
