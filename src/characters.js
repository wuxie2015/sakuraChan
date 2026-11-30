export const CHARACTERS = [
  {
    id: 'silk',
    name: 'Silk',
    monogram: 'S',
    accent: '#544064',
    greeting: '你好，我是 Silk。想聊些什么？',
    placeholder: '和 Silk 说点什么…',
    assetDir: '/character/live25d',
    aspect: 479 / 1024,
    faceRect: [144 / 479, 1 - 256 / 1024, 224 / 479, 224 / 1024],
    portraitCam: {x: 0.038, y: 0.54, z: 1.82},
    fullCam: {x: 0.025, y: 0.0, z: 3.62},
  },
  {
    id: 'kanna',
    name: '康娜',
    monogram: '康',
    accent: '#6f6299',
    greeting: '唔…你好，我是康娜。有好吃的吗？',
    placeholder: '和康娜说点什么…',
    assetDir: '/character/kanna',
    aspect: 479 / 1024,
    faceRect: [144 / 479, 1 - 256 / 1024, 224 / 479, 224 / 1024],
    portraitCam: {x: 0.0, y: 0.52, z: 1.82},
    fullCam: {x: 0.0, y: 0.0, z: 3.62},
  },
];

export function getCharacter(id) {
  return CHARACTERS.find(c => c.id === id) || CHARACTERS[0];
}
