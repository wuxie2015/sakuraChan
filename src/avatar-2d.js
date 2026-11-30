import {initAvatarActions} from './avatar-actions.js';
import {initDialogue} from './dialogue.js';
import './style.css';

const stage = document.querySelector('#scene');
const status = document.querySelector('#loading');
const portrait = new Image();
portrait.className = 'silk-sprite';
portrait.alt = 'Silk 的二次元半身立绘，蓝灰长发、金瞳，穿制服并抬手靠近脸颊';

stage.classList.add('flat-stage');
stage.append(portrait);
portrait.onload = () => { status.hidden = true; };
portrait.onerror = () => {
  status.textContent = '角色立绘加载失败，请刷新页面。';
};
portrait.src = '/character/silk-cel-portrait.png';
const {setSpeech, setExpression} = initAvatarActions(stage, portrait);
if (new URLSearchParams(location.search).get('mode') === 'interpret') {
  document.querySelector('.conversation').hidden = true;
  document.querySelector('.view-switch').hidden = true;
  stage.classList.add('interpret-stage');
  void import('./interpretation.js').then(({initInterpretation}) => initInterpretation(setSpeech));
} else {
  const link = document.querySelector('.view-switch');
  link.href = './';
  link.textContent = '查看 3D 版';
  initDialogue(setSpeech, setExpression);
}
