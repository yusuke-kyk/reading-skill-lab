import {questionKey, latestAttempts} from './quiz.js';

// イラストとセリフはここで差し替え可能。外部通信や追加の保存は行わない。
export const JB_IMAGE = {src:'./assets/jb.png', alt:'JB（ジャイアント・ブドウ先生）'};
export const JB_MESSAGES = {
  welcome:'ようこそ！わしはJB、ジャイアント・ブドウ先生じゃ。一問から、読解の修行を始めよう！',
  review:'間違いは成長の種じゃ！復習で根拠を確かめ、理解を深めるのじゃ。',
  progress:'半分以上の問題に取り組んだのう。積み重ねが力になるぞ！',
  advanced:'見事じゃ！たくさんの問題に取り組んでおる。その調子で、丁寧に読み続けるのじゃ！',
  complete:'すべての問題に取り組んだのう！学習レポートを見て、次に磨く分野を選ぶのじゃ。',
  steady:'一問ずつ、確実に読んでいこう！自分のペースで続けるのじゃ。',
  careful:'焦るでない。根拠を文に求めるのじゃ。じっくり考えた一問が力になるぞ！'
};
export function selectJBMessage({questions, attempts, timeoutCount=0, checkCount=0},random=Math.random) {
  const latest=latestAttempts(attempts);
  const studied=questions.filter(q=>latest.has(questionKey(q)));
  if (attempts.length===0 && timeoutCount===0 && checkCount===0) return JB_MESSAGES.welcome;
  if (studied.some(q=>latest.get(questionKey(q)).isCorrect===false)) return JB_MESSAGES.review;
  if (questions.length>0 && studied.length===questions.length) return JB_MESSAGES.complete;
  if (questions.length>0 && studied.length>=Math.ceil(questions.length*0.8)) return JB_MESSAGES.advanced;
  if (questions.length>0 && studied.length>=Math.ceil(questions.length*0.5)) return JB_MESSAGES.progress;
  return random()<0.5 ? JB_MESSAGES.steady : JB_MESSAGES.careful;
}
export function attachJBImageFallback(image,fallback) {
  if (!image || !fallback || !image.addEventListener) return;
  const showFallback=()=>{image.hidden=true;fallback.hidden=false};
  image.addEventListener('error',showFallback,{once:true});
  // キャッシュ済みの読込失敗も扱う。
  if (image.complete && image.naturalWidth===0) showFallback();
}
