// Coordinates are in the artwork at 656 px wide for the portrait and 444 px for the phone pose.
// Each patch describes the feature center and the feathered region around it.
const faces = {
  portrait: {
    width: 656,
    eyes: [[241, 184, 36, 24], [335, 167, 36, 25]],
    brows: [[239, 153, 30, 10], [328, 137, 32, 10]],
    mouth: [295, 240, 25, 13],
    angle: -.14,
  },
  phone: {
    width: 444,
    eyes: [[193, 130, 24, 16], [257, 124, 24, 16]],
    brows: [[190, 109, 19, 8], [252, 102, 21, 8]],
    mouth: [229, 169, 16, 9],
    angle: -.03,
  },
};

const looks = {
  neutral: {eyes: 1, brow: 0, tilt: 0, smile: .13},
  happy: {eyes: .77, brow: -.12, tilt: 0, smile: .42},
  surprised: {eyes: 1.19, brow: -.28, tilt: 0, smile: 0},
  concerned: {eyes: .87, brow: -.14, tilt: .22, smile: -.13},
  thinking: {eyes: .87, brow: .04, tilt: -.12, smile: -.03},
};

export function createFaceLayer(stage) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.hidden = true;
  stage.append(canvas);
  const context = canvas.getContext('2d');
  const patch = document.createElement('canvas');
  const paint = patch.getContext('2d');
  let lastImage, lastExpression, lastOpening;

  // The feathered edges keep the features aligned with the surrounding skin and hair.
  function blend(image, scale, [x, y, rx, ry], zoom, shift, tilt, erase = false) {
    patch.width = Math.ceil(rx * scale * 2);
    patch.height = Math.ceil(ry * scale * 2);
    paint.setTransform(scale, 0, 0, scale, patch.width / 2, patch.height / 2);
    if (erase) {
      paint.drawImage(image, (x - rx) * scale, (y + ry * .62) * scale, 2 * rx * scale, scale,
        -rx, -ry, 2 * rx, 2 * ry);
    } else {
      paint.transform(1, tilt, 0, zoom, 0, shift);
      paint.drawImage(image, (x - rx * 1.3) * scale, (y - ry * 1.5) * scale,
        2.6 * rx * scale, 3 * ry * scale, -rx * 1.3, -ry * 1.5, 2.6 * rx, 3 * ry);
    }
    paint.globalCompositeOperation = 'destination-in';
    paint.setTransform(patch.width / 2, 0, 0, patch.height / 2, patch.width / 2, patch.height / 2);
    const feather = paint.createRadialGradient(0, 0, .78, 0, 0, 1);
    feather.addColorStop(0, '#000');
    feather.addColorStop(1, '#0000');
    paint.fillStyle = feather;
    paint.fillRect(-1, -1, 2, 2);
    context.drawImage(patch, x - rx, y - ry, rx * 2, ry * 2);
  }

  function drawMouth(face, look, expression, opening) {
    const [x, y, rx, ry] = face.mouth;
    const round = expression === 'surprised';
    const halfWidth = rx * (round ? .36 : .58);
    const corner = -halfWidth * look.smile;
    const height = round ? ry * (.32 + opening * .8) : ry * opening;
    context.save();
    context.translate(x, y);
    context.rotate(face.angle);
    context.beginPath();
    context.moveTo(-halfWidth, corner);
    context.quadraticCurveTo(0, -height * .76, halfWidth, corner);
    if (height > 0) {
      context.quadraticCurveTo(0, height * 1.6, -halfWidth, corner);
      context.fillStyle = '#724b58';
      context.fill();
    }
    context.lineWidth = ry * .11;
    context.lineCap = 'round';
    context.strokeStyle = '#574350';
    context.stroke();
    if (height > ry * .45) {
      context.clip();
      context.beginPath();
      context.ellipse(0, height * .56, halfWidth * .69, height * .32, 0, 0, Math.PI * 2);
      context.fillStyle = '#cb7c89';
      context.fill();
    }
    context.restore();
  }

  return (image, pose, expression, opening) => {
    canvas.hidden = !image?.naturalWidth || (expression === 'neutral' && opening === 0);
    if (canvas.hidden) return;
    if (lastImage === image && lastExpression === expression && lastOpening === opening) return;
    lastImage = image;
    lastExpression = expression;
    lastOpening = opening;
    canvas.className = pose === 'phone' ? 'silk-sprite action-sprite' : 'silk-sprite';
    canvas.dataset.kind = pose;
    if (canvas.width !== image.naturalWidth || canvas.height !== image.naturalHeight) {
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
    }
    context.resetTransform();
    context.clearRect(0, 0, canvas.width, canvas.height);
    const face = faces[pose];
    const scale = canvas.width / face.width;
    const look = looks[expression];
    context.scale(scale, scale);
    if (expression !== 'neutral') {
      face.eyes.forEach(eye => blend(image, scale, eye, look.eyes, 0, 0));
      face.brows.forEach((brow, index) => blend(image, scale, brow, 1,
        brow[3] * look.brow * (expression === 'thinking' && index === 0 ? -2 : 1),
        look.tilt * (index === 0 ? -1 : 1)));
    }
    blend(image, scale, face.mouth, 1, 0, 0, true);
    drawMouth(face, look, expression, opening);
  };
}
