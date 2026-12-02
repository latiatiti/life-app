import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { dinero, fechaCorta, parsearMonto } from '../core/format';
import { useTabla } from '../core/db';
import { Modal } from '../ui/ui';
import { confirmar } from '../ui/Deshacer';
import { usePerfil } from '../core/auth';
import { T_CHATS, type ChatWa } from '../modules/whatsapp/modelo';
import {
  SENTIDOS, aMano, aceptar, amigosDe, anotar, conectable, conectados, corregir, cortar, cuenta, cuentaDe, entendido,
  iniciales, invitaciones, invitar, nombreEnMiLibreta, paraRevisar, rechazar, refrescarAmigos, respuestas, responder,
  textoSaldo, tonoDe, useCompartidos, useVinculos,
  type Amigo, type Compartido, type Sentido, type Vinculo,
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


/* ---------- Amigos conectados (2026-12-01, boceto diseno/amigos-conectados-boceto.html) ---------- */

const MOTIVOS = ['No fui / no era conmigo', 'Ya estaba cargado', 'Ya lo pagué'];

/** Un renglón que te cargó un amigo: Va / Corregir / No es así, ahí mismo. */
function Llega({ f }: { f: Compartido }) {
  const [modo, setModo] = useState<'' | 'corregir' | 'rechazar'>('');
  const [parte, setParte] = useState(String(Math.abs(Number(f.monto))));
  const [porque, setPorque] = useState('');
  const [error, setError] = useState('');
  const debes = Number(f.monto) < 0;
  async function guardarCorreccion(e: FormEvent) {
    e.preventDefault();
    const n = parsearMonto(parte);
    if (!(n >= 0)) return setError('Poné cuánto te toca');
    await corregir(f, n, porque);
  }
  return (
    <div className="ami-llega">
      <span className="ami-de">↙ cargado por {f.persona} · {fechaCorta(f.fecha)}</span>
      <div className="ami-llega-fila">
        <span>{f.descripcion || 'Sin detalle'}{Number(f.total) !== Math.abs(Number(f.monto)) && <span className="ami-sub">total {dinero(Number(f.total))}</span>}</span>
        <span className={`ami-num ${debes ? 'ami-n-debes' : 'ami-n-deben'}`}>{debes ? '−' : '+'}{dinero(Math.abs(Number(f.monto)))}</span>
      </div>
      {modo === '' && (
        <div className="pieza-ops">
          <button type="button" className="btn chico btn-primario" onClick={() => void aceptar(f)}>Va</button>
          <button type="button" className="btn chico" onClick={() => setModo('corregir')}>Corregir</button>
          <button type="button" className="btn chico ami-no" onClick={() => setModo('rechazar')}>No es así</button>
        </div>
      )}
      {modo === 'corregir' && (
        <form className="pieza ami-form" onSubmit={guardarCorreccion}>
          <label className="pieza-fila"><span className="pieza-pre ami-et">{debes ? 'Te toca' : 'Te debe'}</span>
            <input className="pieza-campo" inputMode="decimal" value={parte} onChange={(e) => setParte(e.target.value)} autoFocus /></label>
          <label className="pieza-fila"><span className="pieza-pre ami-et">Por qué</span>
            <input className="pieza-campo" value={porque} onChange={(e) => setPorque(e.target.value)} placeholder={`Le llega a ${f.persona}`} /></label>
          {error && <span className="pieza-error">{error}</span>}
          <div className="pieza-fila"><button type="submit" className="btn chico btn-primario">Guardar corrección</button><button type="button" className="btn chico" onClick={() => setModo('')}>Cancelar</button></div>
        </form>
      )}
      {modo === 'rechazar' && (
        <div className="pieza ami-form">
          <div className="pieza-ops" role="radiogroup" aria-label="Qué pasó">
            {MOTIVOS.map((m) => <button key={m} type="button" role="radio" aria-checked={porque === m} className={`btn chico ${porque === m ? 'activo' : ''}`} onClick={() => setPorque(m)}>{m}</button>)}
          </div>
          <div className="pieza-fila"><button type="button" className="btn chico ami-no" onClick={() => void rechazar(f, porque)}>Rechazar</button><button type="button" className="btn chico" onClick={() => setModo('')}>Cancelar</button></div>
        </div>
      )}
    </div>
  );
}

/** Lo tuyo que el otro corrigió o rechazó. */
function Respuesta({ f }: { f: Compartido }) {
  const rechazo = f.estado === 'rechazado';
  return (
    <div className="ami-llega">
      <span className="ami-de">{f.persona} {rechazo ? 'lo rechazó' : 'lo corrigió'}{f.nota ? `: "${f.nota}"` : ''}</span>
      <div className="ami-llega-fila">
        <span>{f.descripcion || 'Sin detalle'} <span className="ami-sub">{fechaCorta(f.fecha)}{rechazo ? ' · ya no suma' : ''}</span></span>
        <span className={`ami-num ${rechazo ? 'ami-tachado' : Number(f.monto) < 0 ? 'ami-n-debes' : 'ami-n-deben'}`}>{dinero(Math.abs(Number(f.monto)))}</span>
      </div>
      <div className="pieza-ops"><button type="button" className="btn chico" onClick={() => void entendido(f)}>Entendido</button></div>
    </div>
  );
}

/** Te invitaron a conectar: elegís cómo lo tenés en tu libreta. */
function Invitacion({ v, nombres }: { v: Vinculo; nombres: string[] }) {
  const [nombre, setNombre] = useState(nombres.find((n) => n.toLowerCase() === v.quien_invita.toLowerCase()) ?? v.quien_invita);
  const [error, setError] = useState('');
  const hacer = (si: boolean) => responder(v.id, si, nombre).catch((e: Error) => setError(e.message));
  return (
    <div className="ami-llega">
      <span className="ami-de">{v.quien_invita} quiere conectar sus cuentas</span>
      <p className="nota">Lo que uno anote con el otro le aparece al otro, para revisar.</p>
      <label className="pieza-fila"><span className="pieza-pre ami-et">En tu libreta</span>
        <input className="pieza-campo" list="ami-nombres" value={nombre} onChange={(e) => setNombre(e.target.value)} /></label>
      {error && <span className="pieza-error">{error}</span>}
      <div className="pieza-ops"><button type="button" className="btn chico btn-primario" onClick={() => void hacer(true)}>Aceptar</button><button type="button" className="btn chico" onClick={() => void hacer(false)}>Ahora no</button></div>
    </div>
  );
}

/** "+ Amigo": conectar con alguien que tiene LIFE, por su usuario. */
function FormConectar({ persona: fija, onListo }: { persona?: string; onListo: () => void }) {
  const [usuario, setUsuario] = useState('');
  const [nombre, setNombre] = useState(fija ?? '');
  const [error, setError] = useState('');
  const [enviado, setEnviado] = useState(false);
  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!usuario.trim()) return setError('Poné su usuario de LIFE');
    if (!nombre.trim()) return setError('¿Cómo lo tenés en tu libreta?');
    try { await invitar(usuario, nombre); setEnviado(true); } catch (err) { setError((err as Error).message); }
  }
  if (enviado) return (
    <div className="pieza ami-form">
      <p>Listo, le llegó la invitación a <b>{usuario}</b>. Cuando acepte, lo que anoten con el otro le aparece al otro.</p>
      <div className="pieza-fila"><button type="button" className="btn chico btn-primario" onClick={onListo}>Listo</button></div>
    </div>
  );
  return (
    <form className="pieza ami-form" onSubmit={enviar}>
      <label className="pieza-fila"><span className="pieza-pre ami-et">Usuario</span>
        <input className="pieza-campo" value={usuario} onChange={(e) => setUsuario(e.target.value)} placeholder="Su usuario para entrar a LIFE" autoCapitalize="off" autoFocus /></label>
      {!fija && (
        <label className="pieza-fila"><span className="pieza-pre ami-et">En tu libreta</span>
          <input className="pieza-campo" list="ami-nombres" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Ulises (si ya está, elegilo)" /></label>
      )}
      <p className="nota">Lo que ya tenían anotado queda como está. Desde que acepte, lo nuevo viaja solo.</p>
      {error && <span className="pieza-error">{error}</span>}
      <div className="pieza-fila"><button type="submit" className="btn chico btn-primario">Mandar invitación</button><button type="button" className="btn chico" onClick={onListo}>Cancelar</button></div>
    </form>
  );
}

function Cuenta({ amigo, vinculo, onCerrar }: { amigo: Amigo; vinculo?: Vinculo; onCerrar: () => void }) {
  const { filas } = useCompartidos();
  const { filas: chats } = useTabla<ChatWa>(T_CHATS);
  const [anotando, setAnotando] = useState(false);
  const [conectando, setConectando] = useState(false);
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
          {vinculo && <p className="nota ami-conectado">● conectado: lo que anote cada uno le llega al otro</p>}
        </div>
      </div>
      {conectando ? (
        <FormConectar persona={amigo.persona} onListo={() => setConectando(false)} />
      ) : anotando ? (
        <FormAnotar persona={amigo.persona} sugerido={debes ? 'le_pague' : amigo.saldo > 0 ? 'me_pago' : 'me_debe'} onListo={() => setAnotando(false)} />
      ) : (
        <div className="pieza-fila ami-acciones">
          <button type="button" className={`btn chico ${debes ? 'btn-primario' : ''}`} onClick={() => setAnotando(true)}>{debes ? 'Le pagué' : amigo.saldo > 0 ? 'Me pagó / anotar' : 'Anotar'}</button>
          {tel && <a className="btn chico" href={`https://wa.me/${tel}`} target="_blank" rel="noreferrer">Abrir su WhatsApp ↗</a>}
          {conectable && !vinculo && <button type="button" className="btn chico" onClick={() => setConectando(true)}>Conectar con su LIFE</button>}
          {vinculo && <button type="button" className="btn chico" onClick={async () => { if (await confirmar(`¿Desconectar a ${amigo.persona}? Lo anotado queda; lo nuevo ya no viaja.`, 'Desconectar')) await cortar(vinculo.id); }}>Desconectar</button>}
          <button type="button" className="btn chico" onClick={onCerrar}>Listo</button>
        </div>
      )}
      <ol className="ami-historial">
        {lista.slice(0, 30).map(({ fila, saldo }) => (
          <li key={fila.id}>
            <span className="ami-fecha">{fechaCorta(fila.fecha)}</span>
            <span className="ami-desc">{fila.descripcion || SENTIDOS[fila.monto >= 0 ? 'me_debe' : 'le_debo']}
              {fila.origen && <span className="ami-de"> · cargó {fila.persona}{fila.estado === 'nuevo' ? ', para revisar' : ''}</span>}
              {fila.nota && <span className="ami-sub">{fila.nota}</span>}</span>
            <span className={`ami-num ${!cuenta(fila) ? 'ami-tachado' : fila.monto < 0 ? 'ami-n-debes' : 'ami-n-deben'}`}>{fila.monto >= 0 ? '+' : '−'}{dinero(Math.abs(fila.monto))}</span>
            <span className="ami-num ami-corrido">{dinero(saldo)}</span>
          </li>
        ))}
      </ol>
      {lista.length > 30 && <p className="nota">Lo anterior está en Plata.</p>}
    </div>
  );
}

function Fila({ a, onAbrir, conectado, revisar }: { a: Amigo; onAbrir: () => void; conectado?: boolean; revisar?: number }) {
  const debes = a.saldo < 0;
  return (
    <button type="button" className={`ami-fila ${debes ? 'debes' : ''}`} onClick={onAbrir}>
      <Avatar nombre={a.persona} />
      <span className="ami-nom">{a.persona}<span className="ami-sub">{revisar ? `${revisar} para revisar · ` : conectado ? 'conectado · ' : ''}{a.cosas > 1 ? `${a.cosas} cosas · ` : ''}{a.detalle ? a.detalle : ''}{a.ultima ? ` · ${fechaCorta(a.ultima)}` : ''}</span></span>
      <span className={`ami-num ${debes ? 'ami-n-debes' : a.saldo >= 1 ? 'ami-n-deben' : ''}`}>{debes ? '−' : a.saldo >= 1 ? '+' : ''}{dinero(Math.abs(a.saldo))}</span>
    </button>
  );
}

/** La tarjeta "Amigos" del Inicio. */
export function Amigos({ className = '' }: { className?: string }) {
  const { filas, cargado } = useCompartidos();
  const { filas: vinculos } = useVinculos();
  const yo = usePerfil().user_id ?? '';
  const [abierto, setAbierto] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [conectar, setConectar] = useState(false);
  // Lo que cargan los amigos llega desde la base: al volver a la app se trae de nuevo.
  useEffect(() => {
    const alVolver = () => { if (document.visibilityState === 'visible') refrescarAmigos(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, []);
  const llegan = paraRevisar(filas);
  const resp = respuestas(filas);
  const invit = invitaciones(vinculos, yo);
  const conect = conectados(vinculos);
  const vinculoDe = (persona: string) => conect.find((v) => nombreEnMiLibreta(v, yo).toLowerCase() === persona.toLowerCase());
  const revisarDe = (persona: string) => llegan.filter((f) => f.persona === persona).length;
  const nombres = [...new Set(filas.map((f) => f.persona.trim()).filter(Boolean))];
  const todos = amigosDe(filas);
  const deben = todos.filter((a) => a.saldo >= 1);
  const debes = todos.filter((a) => a.saldo <= -1);
  const mano = todos.filter((a) => aMano(a.saldo));
  const suma = (l: Amigo[]) => l.reduce((s, a) => s + a.saldo, 0);
  const actual = todos.find((a) => a.persona === abierto);
  if (!cargado && !filas.length && !invit.length) return null;
  const fila = (a: Amigo) => <Fila key={a.persona} a={a} conectado={!!vinculoDe(a.persona)} revisar={revisarDe(a.persona)} onAbrir={() => setAbierto(a.persona)} />;

  return (
    <section className={`tarjeta ami ${className}`} aria-label="Amigos y deudas">
      <header className="midia-cab"><h2>Amigos</h2><span className="ami-cab-acc">
        {conectable && <button type="button" className="pieza-volver" onClick={() => setConectar(true)}>+ Amigo</button>}
        <button type="button" className="pieza-volver" onClick={() => setNuevo(true)}>+ Anotar</button></span></header>
      <datalist id="ami-nombres">{nombres.map((n) => <option key={n} value={n} />)}</datalist>
      {invit.map((v) => <Invitacion key={v.id} v={v} nombres={nombres} />)}
      {(llegan.length > 0 || resp.length > 0) && (
        <div className="ami-grupo">
          <div className="ami-grupo-cab"><span>Para revisar</span><b>{llegan.length + resp.length}</b></div>
          {llegan.map((f) => <Llega key={f.id} f={f} />)}
          {resp.map((f) => <Respuesta key={f.id} f={f} />)}
        </div>
      )}
      {!todos.length ? (
        <div className="ami-vacio">
          <p className="nota">Anotá a alguien que te debe o a quien le debés, y queda acá a la vista.</p>
          <button type="button" className="btn chico btn-primario" onClick={() => setNuevo(true)}>+ Anotar a alguien</button>
        </div>
      ) : (
        <>
          {deben.length > 0 && (
            <div className="ami-grupo">
              <div className="ami-grupo-cab"><span>Te deben</span><b className="ami-n-deben">+{dinero(suma(deben))}</b></div>
              {deben.map(fila)}
            </div>
          )}
          <div className="ami-grupo">
            <div className="ami-grupo-cab"><span>Vos debés</span><b className="ami-n-debes">−{dinero(-suma(debes))}</b></div>
            {debes.map(fila)}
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
        {actual && <Cuenta amigo={actual} vinculo={vinculoDe(actual.persona)} onCerrar={() => setAbierto(null)} />}
      </Modal>
      <Modal titulo="Anotar con un amigo" abierto={nuevo} onCerrar={() => setNuevo(false)}>
        <FormAnotar onListo={() => setNuevo(false)} />
      </Modal>
      <Modal titulo="Conectar con un amigo" abierto={conectar} onCerrar={() => setConectar(false)}>
        <FormConectar onListo={() => setConectar(false)} />
      </Modal>
    </section>
  );
}
