/* Siluetas de pájaros (vistos desde arriba) y comida, prerenderizadas en atlas. */
(function () {
  'use strict';
  const FR = 10, VAR = 3, CELL = 96, PX = 2.4; // PX = pixeles por unidad de mundo en el atlas
  const atlases = new Map();

  function hex(c) { return c; }

  function drawShape(g, phase, v, color, outline) {
    const span = [11.5, 12.6, 10.6][v], sweep = [1, 1.2, 0.85][v], tail = [15.5, 16.5, 14.5][v];
    g.fillStyle = color;
    if (outline) { g.strokeStyle = outline; g.lineWidth = 0.75; g.lineJoin = 'round'; }
    // cuerpo + cola bifurcada
    g.beginPath();
    g.moveTo(11, 0);
    g.bezierCurveTo(9, -2.2, 4, -3.1, -1, -2.9);
    g.bezierCurveTo(-5, -2.7, -8, -1.6, -10, -1.3);
    g.lineTo(-tail, -3.4); g.lineTo(-tail + 2.9, 0); g.lineTo(-tail, 3.4);
    g.lineTo(-10, 1.3);
    g.bezierCurveTo(-8, 1.6, -5, 2.7, -1, 2.9);
    g.bezierCurveTo(4, 3.1, 9, 2.2, 11, 0);
    g.closePath();
    g.fill(); if (outline) g.stroke();
    // alas
    const ang = 0.72 * Math.sin(phase);
    for (let s = -1; s <= 1; s += 2) {
      const sp = span * Math.cos(ang);
      const tipX = 3 - span * 0.95 * sweep - 3.2 * Math.sin(ang) * sweep;
      const tipY = s * sp;
      g.beginPath();
      g.moveTo(3.8, s * 2);
      g.quadraticCurveTo(5.5, s * sp * 0.6, tipX, tipY);
      g.quadraticCurveTo(tipX + 8, s * sp * 0.3, -5.2, s * 2.3);
      g.closePath();
      g.fill(); if (outline) g.stroke();
      // punta de primarias
      g.beginPath();
      g.moveTo(tipX + 1.6, tipY - s * 0.5);
      g.lineTo(tipX - 2.8, tipY + s * 0.6 + 0.6);
      g.lineTo(tipX + 2.6, tipY - s * 2.4);
      g.closePath(); g.fill();
    }
  }

  function getAtlas(color, outline) {
    const key = color + '|' + (outline || '');
    let a = atlases.get(key);
    if (a) return a;
    const cv = document.createElement('canvas');
    cv.width = FR * CELL; cv.height = VAR * CELL;
    const g = cv.getContext('2d');
    for (let v = 0; v < VAR; v++) {
      for (let f = 0; f < FR; f++) {
        g.save();
        g.translate(f * CELL + CELL / 2, v * CELL + CELL / 2);
        g.scale(PX, PX);
        drawShape(g, (f / FR) * Math.PI * 2, v, color, outline);
        g.restore();
      }
    }
    a = cv;
    atlases.set(key, a);
    return a;
  }

  /* Dibuja un pájaro. size = longitud en unidades de mundo (~22 = base). */
  function drawBird(ctx, atlas, v, frame, sx, sy, angle, scale) {
    const k = (scale / PX);
    const c = Math.cos(angle) * k, s = Math.sin(angle) * k;
    ctx.setTransform(c * ctx._dpr, s * ctx._dpr, -s * ctx._dpr, c * ctx._dpr, sx * ctx._dpr, sy * ctx._dpr);
    ctx.drawImage(atlas, frame * CELL, v * CELL, CELL, CELL, -CELL / 2, -CELL / 2, CELL, CELL);
  }

  /* ---------- Comida ---------- */
  const foodCache = new Map();
  function leaf(g, col, vein) {
    g.fillStyle = col;
    g.beginPath(); g.moveTo(-8, 4); g.quadraticCurveTo(-6, -8, 8, -7); g.quadraticCurveTo(8, 6, -8, 4); g.fill();
    g.strokeStyle = vein; g.lineWidth = 1.1; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-8.5, 5); g.lineTo(3, -3); g.stroke();
  }
  function foodFrame(type, color, frame) {
    const key = type + '|' + color + '|' + frame;
    let c = foodCache.get(key); if (c) return c;
    const S = 40, cv = document.createElement('canvas'); cv.width = cv.height = S * 2;
    const g = cv.getContext('2d'); g.scale(2, 2); g.translate(S / 2, S / 2);
    const ink = '#0d0d0e';
    if (type === 0) leaf(g, ink, 'rgba(255,255,255,.85)');
    else if (type === 1) {
      g.strokeStyle = ink; g.lineWidth = 3.4; g.lineCap = 'round'; g.beginPath();
      for (let x = -11; x <= 11; x += 1) {
        const y = Math.sin(x * 0.55 + frame * 1.2) * 3.4;
        x === -11 ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      g.stroke();
      g.fillStyle = ink; g.beginPath(); g.arc(11, Math.sin(11 * 0.55 + frame * 1.2) * 3.4, 2.4, 0, 7); g.fill();
    } else if (type === 2) {
      g.strokeStyle = ink; g.lineWidth = 1.1; g.lineCap = 'round';
      const j = frame % 2 ? 1.2 : -1.2;
      for (let i = -1; i <= 1; i++) {
        g.beginPath(); g.moveTo(i * 3, -1); g.lineTo(i * 5.5 - 5, -6 + j); g.stroke();
        g.beginPath(); g.moveTo(i * 3, 1); g.lineTo(i * 5.5 - 5, 6 - j); g.stroke();
      }
      g.beginPath(); g.moveTo(8, -1.5); g.lineTo(12, -4 + j); g.moveTo(8, 1.5); g.lineTo(12, 4 - j); g.stroke();
      g.fillStyle = ink; g.beginPath(); g.ellipse(0, 0, 8, 4.6, 0, 0, 7); g.fill();
      g.beginPath(); g.arc(8, 0, 2.6, 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(-6, 0); g.lineTo(6, 0); g.stroke();
    } else if (type === 3) {
      g.strokeStyle = '#2d3a26'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-4, 4); g.quadraticCurveTo(-1, -8, 5, -9); g.moveTo(4, 5); g.quadraticCurveTo(3, -4, 5, -9); g.stroke();
      g.fillStyle = '#9b1f2c';
      g.beginPath(); g.arc(-4.2, 5.5, 5, 0, 7); g.fill(); g.beginPath(); g.arc(4.2, 6.2, 5, 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,.45)'; g.beginPath(); g.arc(-5.6, 3.8, 1.5, 0, 7); g.arc(3, 4.6, 1.5, 0, 7); g.fill();
    } else if (type === 4) {
      const gr = g.createRadialGradient(0, 0, 1, 0, 0, 18);
      gr.addColorStop(0, 'rgba(255,214,90,.65)'); gr.addColorStop(1, 'rgba(255,214,90,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 18, 0, 7); g.fill();
      g.save(); g.scale(1.25, 1.25); leaf(g, '#d9a526', 'rgba(255,248,210,.95)'); g.restore();
    } else {
      const dark = /^#(0|1|2|3)/.test(color) ? 'rgba(255,255,255,.7)' : 'rgba(0,0,0,.45)';
      g.save(); g.scale(1.1, 1.1); leaf(g, color, dark); g.restore();
    }
    foodCache.set(key, cv);
    return cv;
  }

  window.BirdSprites = { FR, VAR, getAtlas, drawBird, foodFrame };
})();
