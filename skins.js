/* Skins: solo cambian la apariencia, nunca las estadisticas. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BirdSkins = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LIST = [
    { id: 'negro', name: 'Negro clásico', price: 0, colors: ['#0b0b0c'] },
    { id: 'gris', name: 'Gris ceniza', price: 120, colors: ['#5a5d62'] },
    { id: 'marron', name: 'Marrón tierra', price: 180, colors: ['#5b4030'] },
    { id: 'blanco', name: 'Blanco nieve', price: 260, colors: ['#fbfbf8'], outline: 'rgba(15,15,15,.75)' },
    { id: 'azul', name: 'Azul profundo', price: 340, colors: ['#1f4a86'] },
    { id: 'rojo', name: 'Rojo cardenal', price: 420, colors: ['#a3262b'] },
    { id: 'amarillo', name: 'Amarillo canario', price: 520, colors: ['#e2b520'] },
    { id: 'medianoche', name: 'Medianoche', price: 700, colors: ['#0b0b0c', '#141c3a', '#1d2f66', '#141c3a'], band: 5, special: true },
    { id: 'atardecer', name: 'Atardecer', price: 900, colors: ['#b8462c', '#d9742e', '#e7a33c', '#7b3a5a', '#4a2c5e'], band: 4, special: true },
    { id: 'aurora', name: 'Aurora', price: 1100, colors: ['#1d7a73', '#2fa28a', '#7bcf95', '#2fa28a'], band: 4, special: true },
    { id: 'dorado', name: 'Dorado', price: 1800, colors: ['#c99a2a', '#e6c15a', '#b68416'], band: 3, special: true }
  ];
  const byId = {};
  LIST.forEach((s, i) => { s.index = i; byId[s.id] = s; });
  return { LIST, byId, get(id) { return byId[id] || LIST[0]; }, byIndex(i) { return LIST[i] || LIST[0]; } };
});
