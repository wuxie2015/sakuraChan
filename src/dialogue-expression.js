const concerned = /心疼|抱抱|理解你|听起来.{0,12}(?:不容易|很难|很累|难受)|慢慢来|我陪你|辛苦了|别太自责|一定很难受|i(?:’|')m sorry to hear|that sounds (?:really )?(?:hard|painful)|here for you/iu;
const surprised = /(?:^|[。！？!?\s])\s*(?:诶|欸|咦|哇|天哪|天呐)[！!？?，,、~～\s]|真的吗|没想到|竟然|居然|(?:^|[.!?]\s+)\s*(?:wow|really|no way)[!?,]|びっくり|まさか/iu;
const happy = /恭喜|太(?:好了|棒了)|为你(?:开心|高兴|骄傲)|真替你|做得好|好消息|祝贺|congratulations|well done|happy for you|おめでとう|よかったね/iu;
const sadContext = /难过|伤心|失恋|去世|很沮丧|心情不好|压力好大|被裁员|感觉很孤单|feeling (?:down|sad|lonely)|passed away|got laid off|つらい|悲しい/iu;
const happyContext = /拿到(?:了)?(?:录取|offer)|通过了(?:考试|面试)|升职了|中奖了|生日快乐|我成功了|(?:got|received) (?:the job|an offer)|passed my exam|合格した/iu;

export function selectExpression(text, transcript = '') {
  const reply = transcript.normalize('NFKC');
  const input = text.normalize('NFKC');
  if (concerned.test(reply)) return 'concerned';
  if (happy.test(reply)) return 'happy';
  if (surprised.test(reply)) return 'surprised';
  if (sadContext.test(input)) return 'concerned';
  if (happyContext.test(input)) return 'happy';
  return 'neutral';
}
