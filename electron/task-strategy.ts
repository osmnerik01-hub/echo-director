import type {Task} from '../src/shared.js';
export type TaskStrategy='auto'|'focused'|'roadmap'|'intelligent';
export function isBrowserGameGoal(goal:string){
 return /masa tenisi|table tennis|ping[ -]?pong|\bcanvas\b|(?:tarayıcı|web|html5)\s+oyun|browser game/i.test(goal);
}
export function focusedGoal(goal:string,strategy:TaskStrategy='auto'){
 if(strategy!=='auto')return strategy==='focused';
 const text=goal.toLocaleLowerCase('tr-TR').replaceAll('ı','i');
 return text.length<=450&&!/baştan|yeniden tasarla|uçtan uca|end.to.end|entire|whole project|tüm projeyi|tüm uygulamay[ıi]|projeyi.*analiz|yol haritas[ıi]/.test(text)&&/kaldır|kaldir|sil\b|düzelt|duzelt|değiştir|degistir|güncelle|guncelle|adlandır|remove|rename|fix|update/.test(text)&&/docker|compose|ayar|config|bağımlılık|paket|dependency|metin|text|buton|button|hata|error|bug|başlık|title|readme|belge|documentation|test|port|renk|color|link|url|dosya|file/.test(text);
}
export function focusedScope(files:Record<string,string>,goal:string){
 const docker=/docker|compose/i.test(goal),words=goal.toLowerCase().split(/[^\p{L}\p{N}_.-]+/u).filter(word=>word.length>=4);
 const paths=Object.keys(files).filter(file=>file.length<=250),matches=paths.filter(file=>docker?/docker|compose|readme|start.local|deploy|\.github\/workflows/i.test(file):words.some(word=>file.toLowerCase().includes(word)));
 return (matches.length?matches:paths.filter(file=>/^(README|package\.json|pyproject\.toml|src\/|app\/)/i.test(file))).slice(0,8);
}
export function needsVisualReview(task:Task){return /görsel|arayüz|çizim|animasyon|ekran düzen|renk|siluet|render|layout|visual|screenshot|video|mp4|canvas|css/i.test(task.prompt+' '+(task.criteria??[]).join(' '))||(task.changes??[]).some(change=>/\.(css|scss|html|tsx|jsx|vue|svelte|svg|png|jpe?g|webp|gif)$/i.test(change.path));}
