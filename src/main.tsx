import { createRoot } from 'react-dom/client';
import { SimpleApp } from './simple-app';
import {AppErrorBoundary} from './error-boundary';
window.addEventListener('error',event=>{void window.director?.reportUiError(String(event.error?.stack||event.message)).catch(()=>{});});
window.addEventListener('unhandledrejection',event=>{void window.director?.reportUiError(String(event.reason?.stack||event.reason)).catch(()=>{});});
createRoot(document.getElementById('root')!).render(<AppErrorBoundary><SimpleApp/></AppErrorBoundary>);
