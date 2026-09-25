// Exportación CSV: celdas que empiezan por = + - @ tabulador o salto de línea no deben ser fórmulas.
const { loadApp, tick } = require('./harness');
(async () => {
  const { w, S } = await loadApp();
  const names = ['=HYPERLINK("http://x","clic")', '+52 444', '-1+1', '@SUMA(A1)', '\tTab', "María O'Connor", 'Ana "La" Ruiz'];
  S.groups = [{ id: 'g1', materia: '=Física', grupo: '1B/<x>:?', codigo: 'F1', alumnos: names.map((n, i) => ({ id: 'a' + i, nombre: n, matricula: i === 0 ? '-KV01' : 'M' + i })) }];
  S.reportGroupId = 'g1';
  S.currentReport = { sessions: [{ id: 's1', fecha: '2026-09-20T15:00:00Z' }], attendances: [{ sesion_id: 's1', alumno_id: 'a5', estado: 'presente' }] };
  const out = {};
  w.URL.createObjectURL = (blob) => { out.blob = blob; return 'blob:x'; };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () { out.name = this.getAttribute('download'); };
  const read = (blob) => new Promise(r => { const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(blob); });
  let fails = 0;
  for (const type of ['acumulado', 'matriz']) {
    w.eval(`downloadCSV('${type}')`); await tick();
    const text = (await read(out.blob)).replace(/^\uFEFF/, '');
    const cells = text.split(/\r\n/).filter(Boolean).flatMap(line => line.match(/"(?:[^"]|"")*"|[^,]+/g) || []);
    const dangerous = cells.map(c => c.replace(/^"|"$/g, '').replace(/""/g, '"')).filter(c => /^[=+\-@\t\r]/.test(c));
    const plainOk = text.includes(`"María O'Connor"`) && text.includes(`"Ana ""La"" Ruiz"`);
    const ok = dangerous.length === 0 && plainOk && !/[\/<>:?]/.test(out.name);
    if (!ok) fails++;
    console.log(`${ok ? 'OK' : 'FALLA'} | CSV ${type}: celdas que Excel ejecutaría: ${dangerous.length ? JSON.stringify(dangerous) : 'ninguna'} | nombres normales intactos: ${plainOk ? 'sí' : 'no'} | archivo: ${out.name}`);
    if (type === 'acumulado') console.log('     ejemplo: ' + text.split('\r\n')[1]);
  }
  process.exit(fails ? 1 : 0);
})();
