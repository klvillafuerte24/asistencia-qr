const { loadApp, tick } = require('./harness');
(async () => {
  const { w } = await loadApp();
  const calls = [];
  const fake = { setView(){ calls.push('setView'); return fake; }, addTo(){ return fake; }, on(){}, setLatLng(){}, setRadius(){}, invalidateSize(){ calls.push('invalidateSize'); } };
  w.L = { map: () => { calls.push('map'); return fake; }, tileLayer: () => fake, marker: () => fake, circle: () => fake };
  w.eval('toggleGpsModal(true)');
  await tick(150);
  const open = !w.document.getElementById('gpsConfigModal').classList.contains('hidden');
  w.eval('toggleGpsModal(false)');
  const closed = w.document.getElementById('gpsConfigModal').classList.contains('hidden');
  const ok = open && closed && calls.includes('map') && calls.includes('invalidateSize');
  console.log(`${ok ? 'OK' : 'FALLA'} | modal abre: ${open}, cierra: ${closed}, mapa inicializado: ${calls.includes('map')}, invalidateSize: ${calls.includes('invalidateSize')}`);
  process.exit(ok ? 0 : 1);
})();
