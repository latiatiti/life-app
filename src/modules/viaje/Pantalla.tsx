import { useState, type FormEvent } from 'react';
import { crear, modificar } from '../../core/db';
import { dinero, fechaCorta, fechaLarga, parsearMonto, uid } from '../../core/format';
import { confirmar } from '../../ui/Deshacer';
import { Fila, Lista } from '../../ui/Fila';
import { Campo, Cifra, Modal, Tarjeta, Vacio } from '../../ui/ui';
import { anotar, useCompartidos } from '../economia/amigos';
import {
  T_VIAJES, TIPOS_GASTO, borrarDato, borrarGasto, cuentas, deudasDelViaje, faltanDias, guardarGasto, pendientes,
  sumarCompletar, sumarDato, tildar, useViajes, viajeActual,
  type GastoViaje, type TipoGasto, type Viaje,
} from './modelo';
import './viaje.css';

/* =====================================================================================
 * Pantalla Viaje (boceto de Sapires `diseno/viaje-boceto.html`, dirección A "Ficha").
 * Arriba: destino, fechas y quiénes van + tres cifras (te sale, pagaste, debés a los del viaje).
 * Compu: dos columnas (gastos | deudas, para completar, datos). Celu: una debajo de otra.
 * Lo que no se sabe todavía se ve "a completar" con su botón (pilar 6: cada aviso con su botón).
 * ===================================================================================== */

const montoTxt = (n: number | null | undefined, moneda?: string, aprox?: boolean) =>
  n == null ? 'a completar' : `${aprox ? '~' : ''}${dinero(n, moneda === 'USD' ? 'USD' : 'ARS')}`;

/* ---------- Formularios ---------- */

function FormViaje({ inicial, onListo }: { inicial?: Viaje; onListo: () => void }) {
  const [nombre, setNombre] = useState(inicial?.nombre ?? '');
  const [destino, setDestino] = useState(inicial?.destino ?? '');
  const [ida, setIda] = useState(inicial?.ida ?? '');
  const [vuelta, setVuelta] = useState(inicial?.vuelta ?? '');
  const [amigos, setAmigos] = useState((inicial?.amigos ?? []).join(', '));
  const [notas, setNotas] = useState(inicial?.notas ?? '');
  const [error, setError] = useState('');
  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (!nombre.trim() && !destino.trim()) return setError('Poné a dónde vas');
    if (ida && vuelta && vuelta < ida) return setError('La vuelta es antes de la ida');
    const datos = {
      nombre: nombre.trim() || `Viaje a ${destino.trim()}`, destino: destino.trim() || null,
      ida: ida || null, vuelta: vuelta || null, notas: notas.trim() || null,
      amigos: amigos.split(',').map((s) => s.trim()).filter(Boolean),
    };
    if (inicial) await modificar<Viaje>(T_VIAJES, inicial.id, datos);
    else await crear<Viaje>(T_VIAJES, { ...datos, gastos: [], datos: [], completar: [], activo: true });
    onListo();
  }
  return (
    <form className="form" onSubmit={guardar}>
      <div className="fila-campos">
        <Campo etiqueta="A dónde"><input autoFocus value={destino} onChange={(e) => setDestino(e.target.value)} placeholder="Ej. Río de Janeiro" /></Campo>
        <Campo etiqueta="Nombre (opcional)"><input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Río con los chicos" /></Campo>
      </div>
      <div className="fila-campos">
        <Campo etiqueta="Ida"><input type="date" value={ida} onChange={(e) => setIda(e.target.value)} /></Campo>
        <Campo etiqueta="Vuelta"><input type="date" value={vuelta} onChange={(e) => setVuelta(e.target.value)} /></Campo>
      </div>
      <Campo etiqueta="Quiénes van" ayuda="Separados por coma, con el mismo nombre que en Amigos (así se ven sus deudas acá)."><input value={amigos} onChange={(e) => setAmigos(e.target.value)} placeholder="Ej. Gena, Manu" /></Campo>
      <Campo etiqueta="Notas"><input value={notas} onChange={(e) => setNotas(e.target.value)} /></Campo>
      {error && <p className="error">{error}</p>}
      <button className="btn btn-primario">Guardar</button>
      {inicial && (
        <button type="button" className="btn ancho" onClick={async () => {
          if (!await confirmar('¿Dar el viaje por terminado? Queda guardado, pero deja de verse acá.')) return;
          await modificar<Viaje>(T_VIAJES, inicial.id, { activo: false }); onListo();
        }}>Ya volví: archivar el viaje</button>
      )}
    </form>
  );
}

function FormGasto({ viaje, inicial, onListo }: { viaje: Viaje; inicial?: GastoViaje; onListo: () => void }) {
  const [tipo, setTipo] = useState<TipoGasto>(inicial?.tipo ?? 'pasaje');
  const [concepto, setConcepto] = useState(inicial?.concepto ?? '');
  const [moneda, setMoneda] = useState<'ARS' | 'USD'>(inicial?.moneda ?? 'ARS');
  const [parte, setParte] = useState(inicial?.mi_parte != null ? String(inicial.mi_parte) : '');
  const [total, setTotal] = useState(inicial?.total != null ? String(inicial.total) : '');
  const [pagado, setPagado] = useState(inicial?.pagado != null ? String(inicial.pagado) : '');
  const [aQuien, setAQuien] = useState(inicial?.a_quien ?? '');
  const [aprox, setAprox] = useState(!!inicial?.aprox);
  const [nota, setNota] = useState(inicial?.nota ?? '');
  const num = (s: string) => (s.trim() ? parsearMonto(s) : null);
  async function guardar(e: FormEvent) {
    e.preventDefault();
    await guardarGasto(viaje, {
      id: inicial?.id ?? uid(), tipo, concepto: concepto.trim() || TIPOS_GASTO[tipo], moneda,
      mi_parte: num(parte), total: num(total), pagado: num(pagado), a_quien: aQuien.trim() || null, aprox, nota: nota.trim() || null,
    });
    onListo();
  }
  return (
    <form className="form" onSubmit={guardar}>
      <div className="pieza-ops" role="radiogroup" aria-label="Qué es">
        {(Object.keys(TIPOS_GASTO) as TipoGasto[]).map((t) => (
          <button key={t} type="button" role="radio" aria-checked={tipo === t} className={`btn chico ${tipo === t ? 'activo' : ''}`} onClick={() => setTipo(t)}>{TIPOS_GASTO[t]}</button>
        ))}
      </div>
      <Campo etiqueta="Qué"><input value={concepto} onChange={(e) => setConcepto(e.target.value)} placeholder={TIPOS_GASTO[tipo]} /></Campo>
      <div className="fila-campos">
        <Campo etiqueta="Tu parte" ayuda="Vacío = a completar"><input inputMode="decimal" value={parte} onChange={(e) => setParte(e.target.value)} placeholder="a completar" /></Campo>
        <Campo etiqueta="Moneda"><select value={moneda} onChange={(e) => setMoneda(e.target.value as 'ARS' | 'USD')}><option>ARS</option><option>USD</option></select></Campo>
      </div>
      <div className="fila-campos">
        <Campo etiqueta="Ya pagaste"><input inputMode="decimal" value={pagado} onChange={(e) => setPagado(e.target.value)} placeholder="0" /></Campo>
        <Campo etiqueta="A quién"><input value={aQuien} onChange={(e) => setAQuien(e.target.value)} placeholder="Ej. Gena, Airbnb" /></Campo>
      </div>
      <Campo etiqueta="Total entre todos (opcional)"><input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} /></Campo>
      <label className="via-check"><input type="checkbox" checked={aprox} onChange={(e) => setAprox(e.target.checked)} /> El monto es aproximado</label>
      <Campo etiqueta="Nota"><input value={nota} onChange={(e) => setNota(e.target.value)} /></Campo>
      <button className="btn btn-primario">Guardar</button>
      {inicial && (
        <button type="button" className="btn btn-peligro ancho" onClick={async () => { await borrarGasto(viaje, inicial.id); onListo(); }}>Borrar este gasto</button>
      )}
    </form>
  );
}

function FormPague({ persona, debe, onListo }: { persona: string; debe: number; onListo: () => void }) {
  const [monto, setMonto] = useState(String(Math.round(debe)));
  async function guardar(e: FormEvent) {
    e.preventDefault();
    const n = parsearMonto(monto);
    if (!(n > 0)) return;
    await anotar(persona, 'le_pague', n, `Le pagué a ${persona} (viaje)`);
    onListo();
  }
  return (
    <form className="form" onSubmit={guardar}>
      <p className="nota">Le debés {dinero(debe)}. Queda anotado en Amigos.</p>
      <Campo etiqueta="Cuánto le pagaste"><input autoFocus inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} /></Campo>
      <button className="btn btn-primario">Le pagué</button>
    </form>
  );
}

function AnotarLinea({ placeholder, onAnotar }: { placeholder: string; onAnotar: (t: string) => Promise<unknown> }) {
  const [t, setT] = useState('');
  return (
    <form className="via-linea" onSubmit={async (e) => { e.preventDefault(); if (!t.trim()) return; await onAnotar(t); setT(''); }}>
      <input value={t} onChange={(e) => setT(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      <button className="btn chico" disabled={!t.trim()}>Sumar</button>
    </form>
  );
}

/* ---------- La ficha ---------- */

function Ficha({ v }: { v: Viaje }) {
  const { filas: compartidos } = useCompartidos();
  const [editando, setEditando] = useState(false);
  const [gasto, setGasto] = useState<GastoViaje | 'nuevo' | null>(null);
  const [pago, setPago] = useState<{ persona: string; debe: number } | null>(null);
  const c = cuentas(v, compartidos);
  const deudas = deudasDelViaje(v, compartidos);
  const falta = pendientes(v);
  const dias = faltanDias(v);
  const fechas = v.ida ? `${fechaLarga(v.ida)}${v.vuelta ? ` → ${fechaCorta(v.vuelta)}` : ''}` : null;

  return (
    <div className="via">
      <Tarjeta className="via-cab" titulo={v.destino || v.nombre} accion={<button type="button" className="pieza-volver" onClick={() => setEditando(true)}>Editar</button>}>
        {v.destino && v.nombre !== `Viaje a ${v.destino}` && <p className="nota">{v.nombre}</p>}
        <p className="via-fechas">
          {fechas ? <>{fechas}{dias != null && dias >= 0 && <b> · {dias === 0 ? 'es hoy' : `faltan ${dias} días`}</b>}</>
            : <button type="button" className="via-falta" onClick={() => setEditando(true)}>Fechas a completar</button>}
        </p>
        <div className="via-chips">
          {v.amigos.map((a) => <span key={a} className="chip-fecha">{a}</span>)}
          <button type="button" className="via-chip-mas" onClick={() => setEditando(true)}>{v.amigos.length ? '+ quién más' : '+ quiénes van'}</button>
        </div>
        {v.notas && <p className="nota">{v.notas}</p>}
        <div className="grilla-cifras compacta">
          <Cifra etiqueta="Te sale" valor={`${c.incompleto ? '~' : ''}${dinero(c.teSale)}`} nota={c.usd ? `+ ${dinero(c.usd, 'USD')}` : c.incompleto ? 'faltan datos' : undefined} />
          <Cifra etiqueta="Pagaste" valor={dinero(c.pagado)} />
          <Cifra etiqueta="Debés a los del viaje" valor={dinero(c.debes)} tono={c.debes > 0 ? 'sale' : 'bien'} nota={c.teDeben ? `te deben ${dinero(c.teDeben)}` : 'según Amigos'} />
        </div>
      </Tarjeta>

      <div className="via-cols">
        <Tarjeta titulo="Gastos" accion={<button type="button" className="pieza-volver" onClick={() => setGasto('nuevo')}>+ Gasto</button>}>
          {v.gastos.length ? (
            <Lista>
              {v.gastos.map((g) => (
                <Fila key={g.id} icono={g.tipo === 'pasaje' ? 'transferencia' : g.tipo === 'alojamiento' ? 'caja' : 'pago'}
                  titulo={g.concepto}
                  detalle={[g.pagado ? `pagaste ${dinero(g.pagado, g.moneda)}${g.a_quien ? ` a ${g.a_quien}` : ''}` : g.a_quien ? `a ${g.a_quien}` : null, g.nota].filter(Boolean).join(' · ') || undefined}
                  dato={montoTxt(g.mi_parte, g.moneda, g.aprox)}
                  datoSub={g.total ? `total ${dinero(g.total, g.moneda)}` : g.mi_parte == null ? undefined : 'tu parte'}
                  tono={g.mi_parte == null ? 'atencion' : undefined}
                  onClick={() => setGasto(g)} />
              ))}
            </Lista>
          ) : (
            <Vacio titulo="Todavía no hay gastos" fantasma={['pasaje', 'alojamiento']} accion={{ texto: 'Sumar el pasaje', onClick: () => setGasto('nuevo') }} />
          )}
        </Tarjeta>

        <div className="via-col">
          <Tarjeta titulo="Deudas del viaje">
            {deudas.length ? (
              <Lista>
                {deudas.map((a) => (
                  <Fila key={a.persona} icono="punto" titulo={a.persona}
                    detalle={Math.abs(a.saldo) < 1 ? 'a mano' : a.saldo < 0 ? `le debés · ${a.detalle}` : `te debe · ${a.detalle}`}
                    dato={Math.abs(a.saldo) < 1 ? '—' : `${a.saldo < 0 ? '−' : '+'}${dinero(Math.abs(a.saldo))}`}
                    tono={a.saldo <= -1 ? 'sale' : a.saldo >= 1 ? 'entra' : undefined}
                    accion={a.saldo <= -1 ? <button type="button" className="btn chico" onClick={() => setPago({ persona: a.persona, debe: -a.saldo })}>Le pagué</button> : undefined} />
                ))}
              </Lista>
            ) : <p className="nota">Sumá quiénes van (Editar) y acá aparece lo que les debés o te deben, sacado de Amigos.</p>}
          </Tarjeta>

          <Tarjeta titulo={`Para completar${falta.length ? ` · ${falta.length}` : ''}`}>
            {v.completar.length > 0 && (
              <ul className="via-completar">
                {v.completar.map((q) => (
                  <li key={q.id} className={q.hecho ? 'hecho' : ''}>
                    <label><input type="checkbox" checked={!!q.hecho} onChange={() => void tildar(v, q.id)} /> <span>{q.texto}</span></label>
                  </li>
                ))}
              </ul>
            )}
            {!v.completar.length && <p className="nota">Nada pendiente.</p>}
            <AnotarLinea placeholder="Algo que falta saber" onAnotar={(t) => sumarCompletar(v, t)} />
          </Tarjeta>

          <Tarjeta titulo="Datos">
            {v.datos.length > 0 && (
              <Lista>
                {v.datos.map((d) => (
                  <Fila key={d.id} icono="punto" titulo={d.texto} detalle={d.detalle ?? undefined}
                    accion={<button type="button" className="pieza-volver" aria-label={`Borrar ${d.texto}`} onClick={() => void borrarDato(v, d.id)}>✕</button>} />
                ))}
              </Lista>
            )}
            <AnotarLinea placeholder="Vuelo, escala, dirección…" onAnotar={(t) => sumarDato(v, t)} />
          </Tarjeta>
        </div>
      </div>

      <Modal titulo="Editar viaje" abierto={editando} onCerrar={() => setEditando(false)}>
        {editando && <FormViaje inicial={v} onListo={() => setEditando(false)} />}
      </Modal>
      <Modal titulo={gasto === 'nuevo' ? 'Sumar gasto' : 'Gasto'} abierto={!!gasto} onCerrar={() => setGasto(null)}>
        {gasto && <FormGasto viaje={v} inicial={gasto === 'nuevo' ? undefined : gasto} onListo={() => setGasto(null)} />}
      </Modal>
      <Modal titulo={pago ? `Le pagué a ${pago.persona}` : ''} abierto={!!pago} onCerrar={() => setPago(null)}>
        {pago && <FormPague persona={pago.persona} debe={pago.debe} onListo={() => setPago(null)} />}
      </Modal>
    </div>
  );
}

export function PantallaViaje() {
  const { filas, cargado, error } = useViajes();
  const [nuevo, setNuevo] = useState(false);
  const v = viajeActual(filas);
  if (error) {
    return (
      <Tarjeta titulo="Viaje">
        <p className="nota">Falta preparar la nube para guardar viajes (tabla nueva). En cuanto esté, acá aparece tu viaje.</p>
      </Tarjeta>
    );
  }
  if (!cargado) return null;
  return (
    <>
      {v ? <Ficha v={v} /> : (
        <Tarjeta titulo="Viaje">
          <Vacio titulo="Armá tu próximo viaje: pasajes, alojamiento y quiénes van" fantasma={['pasaje', 'alojamiento', 'le debés']}
            accion={{ texto: 'Armar un viaje', onClick: () => setNuevo(true) }} />
        </Tarjeta>
      )}
      <Modal titulo="Nuevo viaje" abierto={nuevo} onCerrar={() => setNuevo(false)}>
        {nuevo && <FormViaje onListo={() => setNuevo(false)} />}
      </Modal>
    </>
  );
}
