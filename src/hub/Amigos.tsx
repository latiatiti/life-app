import { useState, type CSSProperties, type FormEvent } from 'react';
import { dinero, fechaCorta, parsearMonto } from '../core/format';
import { useTabla } from '../core/db';
import { Modal } from '../ui/ui';
import { T_CHATS, type ChatWa } from '../modules/whatsapp/modelo';
import {
  SENTIDOS, aMano, amigosDe, anotar, cuentaDe, iniciales, textoSaldo, tonoDe, useCompartidos,
  type Amigo, type Sentido,
} from '../modules/economia/amigos';

/* =====================================================================================
 * Amigos y deudas en el Inicio (2026-11-29, pedido de ella; boceto de Sapires
 * `diseno/amigos-deudas-boceto.html`, dirección A "Libreta"). Compu: columna derecha, abajo del uso.
 * Celu: al final del Inicio. Dos grupos con subtotal (Te deben / Vos debés), montos en columna fija,
 * la línea naranja marca lo que te toca pagar a vos. Tocar a alguien abre su cuenta con el saldo corrido
 * y ahí mismo se anota o se paga. Avatar: iniciales con un tono por persona (la foto de WhatsApp, más adelante).
 * ===================================================================================== */

function Avatar({ nombre, chico }: { nombre: string; chico?: boolean }) {
  return (
    <span className={`ami-av ${chico ? 'chico' : ''}`} style={{ '--ami': `oklch(74% 0.09 ${tonoDe(nombre)})` } as CSSProperties} aria-hidden="true">
      {iniciales(nombre)}
    </span>
  );
}

/** Su chat de WhatsApp, buscado por cómo lo tenés agendado (Ulises → "Uli", Chris → "Cristobal"). */
function chatDe(chats: ChatWa[], persona: string): ChatWa | undefined {
  const p = persona.toLowerCase().trim();
  const claves = [p, p.slice(0, 3), p.replace(/^ch/, 'c')].filter((x) => x.length >= 3);
  const ordenados = [...chats].sort((a, b) => (b.ultimo_at ?? '').localeCompare(a.ultimo_at ?? ''));
  return ordenados.find((c) => {
    const n = (c.nombre ?? '').toLowerCase().trim();
    return n && claves.some((k) => n.startsWith(k));
  });
}

function FormAnotar({ persona: fija, sugerido, onListo }: { persona?: string; sugerido?: Sentido; onListo: () => void }) {
  const [persona, setPersona] = useState(fija ?? '');
  const [sentido, setSentido] = useState<Sentido>(sugerido ?? 'me_debe');
  const [monto, setMonto] = useState('');
  const [que, setQue] = useState('');
  const [error, setError] = useState('');
  async function guardar(e: FormEvent) {
    e.preventDefault();
    const n = parsearMonto(monto);
    if (!persona.trim()) return setError('¿Con quién?');
    if (!(n > 0)) return setError('Poné el monto');
    await anotar(persona, sentido, n, que);
    onListo();
  }
  const opciones: Sentido[] = fija ? ['me_debe', 'le_debo', 'me_pago', 'le_pague'] : ['me_debe', 'le_debo'];
  return (
    <form className="pieza ami-form" onSubmit={guardar}>
      {!fija && (
        <label className="pieza-fila"><span className="pieza-pre ami-et">Quién</span>
          <input className="pieza-campo" value={persona} onChange={(e) => setPersona(e.target.value)} placeholder="Ej. Gena" autoFocus /></label>
      )}
      <div className="pieza-ops" role="radiogroup" aria-label="Qué pasó">
        {opciones.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={sentido === s} className={`btn chico ${sentido === s ? 'activo' : ''}`} onClick={() => setSentido(s)}>{SENTIDOS[s]}</button>
        ))}
      </div>
      <label className="pieza-fila"><span className="pieza-pre ami-et">$</span>
        <input className="pieza-campo" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="Monto" autoFocus={!!fija} /></label>
      <label className="pieza-fila"><span className="pieza-pre ami-et">Qué</span>
        <input className="pieza-campo" value={que} onChange={(e) => setQue(e.target.value)} placeholder="Ej. viaje a Río, alojamiento" /></label>
      {error && <span className="pieza-error">{error}</span>}
      <div className="pieza-fila"><button type="submit" className="btn chico btn-primario">Guardar</button><button type="button" className="btn chico" onClick={onListo}>Cancelar</button></div>
    </form>
  );
}

function Cuenta({ amigo, onCerrar }: { amigo: Amigo; onCerrar: () => void }) {
  const { filas } = useCompartidos();
  const { filas: chats } = useTabla<ChatWa>(T_CHATS);
  const [anotando, setAnotando] = useState(false);
  const chat = chatDe(chats, amigo.persona);
  const tel = (chat?.telefono ?? '').replace(/\D/g, '');
  const lista = cuentaDe(filas, amigo.persona);
  const debes = amigo.saldo < 0;
  return (
    <div className="ami-cuenta">
      <div className="ami-cuenta-cab">
        <Avatar nombre={amigo.persona} />
        <div>
          <b className={debes ? 'ami-n-debes' : ''}>{textoSaldo(amigo)}</b>
          {chat && <p className="nota">WhatsApp: {chat.nombre}</p>}
        </div>
      </div>
      {anotando ? (
        <FormAnotar persona={amigo.persona} sugerido={debes ? 'le_pague' : amigo.saldo > 0 ? 'me_pago' : 'me_debe'} onListo={() => setAnotando(false)} />
      ) : (
        <div className="pieza-fila ami-acciones">
          <button type="button" className={`btn chico ${debes ? 'btn-primario' : ''}`} onClick={() => setAnotando(true)}>{debes ? 'Le pagué' : amigo.saldo > 0 ? 'Me pagó / anotar' : 'Anotar'}</button>
          {tel && <a className="btn chico" href={`https://wa.me/${tel}`} target="_blank" rel="noreferrer">Abrir su WhatsApp ↗</a>}
          <button type="button" className="btn chico" onClick={onCerrar}>Listo</button>
        </div>
      )}
      <ol className="ami-historial">
        {lista.slice(0, 30).map(({ fila, saldo }) => (
          <li key={fila.id}>
            <span className="ami-fecha">{fechaCorta(fila.fecha)}</span>
            <span className="ami-desc">{fila.descripcion || SENTIDOS[fila.monto >= 0 ? 'me_debe' : 'le_debo']}</span>
            <span className={`ami-num ${fila.monto < 0 ? 'ami-n-debes' : ''}`}>{fila.monto >= 0 ? '+' : '−'}{dinero(Math.abs(fila.monto))}</span>
            <span className="ami-num ami-corrido">{dinero(saldo)}</span>
          </li>
        ))}
      </ol>
      {lista.length > 30 && <p className="nota">Lo anterior está en Plata.</p>}
    </div>
  );
}

function Fila({ a, onAbrir }: { a: Amigo; onAbrir: () => void }) {
  const debes = a.saldo < 0;
  return (
    <button type="button" className={`ami-fila ${debes ? 'debes' : ''}`} onClick={onAbrir}>
      <Avatar nombre={a.persona} />
      <span className="ami-nom">{a.persona}<span className="ami-sub">{a.cosas > 1 ? `${a.cosas} cosas · ` : ''}{a.detalle ? a.detalle : ''}{a.ultima ? ` · ${fechaCorta(a.ultima)}` : ''}</span></span>
      <span className={`ami-num ${debes ? 'ami-n-debes' : ''}`}>{dinero(Math.abs(a.saldo))}</span>
    </button>
  );
}

/** La tarjeta "Amigos" del Inicio. */
export function Amigos({ className = '' }: { className?: string }) {
  const { filas, cargado } = useCompartidos();
  const [abierto, setAbierto] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const todos = amigosDe(filas);
  const deben = todos.filter((a) => a.saldo >= 1);
  const debes = todos.filter((a) => a.saldo <= -1);
  const mano = todos.filter((a) => aMano(a.saldo));
  const suma = (l: Amigo[]) => l.reduce((s, a) => s + a.saldo, 0);
  const actual = todos.find((a) => a.persona === abierto);
  if (!cargado && !filas.length) return null;

  return (
    <section className={`tarjeta ami ${className}`} aria-label="Amigos y deudas">
      <header className="midia-cab"><h2>Amigos</h2><button type="button" className="pieza-volver" onClick={() => setNuevo(true)}>+ Anotar</button></header>
      {!todos.length ? (
        <div className="ami-vacio">
          <p className="nota">Anotá a alguien que te debe o a quien le debés, y queda acá a la vista.</p>
          <button type="button" className="btn chico btn-primario" onClick={() => setNuevo(true)}>+ Anotar a alguien</button>
        </div>
      ) : (
        <>
          {deben.length > 0 && (
            <div className="ami-grupo">
              <div className="ami-grupo-cab"><span>Te deben</span><b>{dinero(suma(deben))}</b></div>
              {deben.map((a) => <Fila key={a.persona} a={a} onAbrir={() => setAbierto(a.persona)} />)}
            </div>
          )}
          <div className="ami-grupo">
            <div className="ami-grupo-cab"><span>Vos debés</span><b>{dinero(-suma(debes))}</b></div>
            {debes.map((a) => <Fila key={a.persona} a={a} onAbrir={() => setAbierto(a.persona)} />)}
            {!debes.length && <p className="ami-nada">No le debés a nadie.</p>}
          </div>
          {mano.length > 0 && (
            <p className="ami-mano">A mano: {mano.map((a, i) => (
              <span key={a.persona}>{i > 0 && ', '}<button type="button" className="pieza-volver" onClick={() => setAbierto(a.persona)}>{a.persona}</button></span>
            ))}</p>
          )}
        </>
      )}
      <Modal titulo={actual ? actual.persona : ''} abierto={!!actual} onCerrar={() => setAbierto(null)}>
        {actual && <Cuenta amigo={actual} onCerrar={() => setAbierto(null)} />}
      </Modal>
      <Modal titulo="Anotar con un amigo" abierto={nuevo} onCerrar={() => setNuevo(false)}>
        <FormAnotar onListo={() => setNuevo(false)} />
      </Modal>
    </section>
  );
}
