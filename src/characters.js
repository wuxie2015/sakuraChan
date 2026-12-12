const FACE_RECT = [144 / 479, 1 - 256 / 1024, 224 / 479, 224 / 1024];

export const CHARACTERS = [
  {id: 'silk', name: '祥子', monogram: '祥', accent: '#544064', greeting: '你好，我是祥子。想聊些什么？', placeholder: '和祥子说点什么…', assetDir: './character/live25d', aspect: 479 / 1024, faceRect: FACE_RECT, portraitCam: {x: 0.038, y: 0.54, z: 1.82}, fullCam: {x: 0.025, y: 0.0, z: 3.62}},
  {id: 'kanna', name: '康娜', monogram: '康', accent: '#6f6299', greeting: '唔…你好，我是康娜。有好吃的吗？', placeholder: '和康娜说点什么…', assetDir: './character/kanna', aspect: 479 / 1024, faceRect: FACE_RECT, portraitCam: {x: 0.0, y: 0.52, z: 1.82}, fullCam: {x: 0.0, y: 0.0, z: 3.62}},
];

export const getCharacter = id => CHARACTERS.find(c => c.id === id) || CHARACTERS[0];
