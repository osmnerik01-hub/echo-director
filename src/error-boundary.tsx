import {Component,type ReactNode} from 'react';
export class AppErrorBoundary extends Component<{children:ReactNode},{error:string}> {
 state={error:''};
 static getDerivedStateFromError(error:Error){return {error:error.message};}
 componentDidCatch(error:Error){console.error('Director arayüz hatası:',error);void window.director?.reportUiError(error.stack||error.message).catch(()=>{});}
 render(){return this.state.error?<main className="one-loading" role="alert"><h1>Arayüz görüntülenemedi</h1><p>Görev kayıtları korunuyor. Görünümü yeniden yükleyebilirsiniz.</p><pre>{this.state.error}</pre><button className="secondary" onClick={()=>location.reload()}>Görünümü yeniden yükle</button></main>:this.props.children;}
}
