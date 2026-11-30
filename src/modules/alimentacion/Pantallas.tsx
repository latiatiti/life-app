import { confirmar } from '../../ui/Deshacer';
import { useEffect, useState } from 'react';
import { crear, eliminar, modificar } from '../../core/db';
import { hoy } from '../../core/format';
import { AConfigurar } from '../../ui/AConfigurar';
import { Campo, Cifra, Icono, Medidor, Modal, Tarjeta, Vacio } from '../../ui/ui';
import { entrenoHoy, useSesiones } from '../entrenamiento/modelo';
import { useProductos } from '../stock/modelo';
import {
  faltaPara, fotoDePlato, generarFotos, guardarMetas, METAS_BASE, metasDelDia, MOMENTOS, registrarComida, TA, totalesDia,
  useComidas, useExtras, useMetas, usePlatos,
  type Extra, type Ingrediente, type Momento, type Plato,
} from './modelo';

const n = (t: string) => Number(t.replace(',', '.')) || 0;

function momentoSugerido(): Momento {
  const h = new Date().getHours();
  return h < 11 ? 'desayuno' : h < 15 ? 'almuerzo' : h < 19 ? 'merienda' : 'cena';
}

/** Foto guardada del plato. Sin foto todavía: cuadro con la inicial y "foto en camino". */
function FotoPlato({ plato }: { plato: Plato }) {
  const [mal, setMal] = useState(false);
  const url = fotoDePlato(plato);
  if (!url || mal) {
    const espera = !url && !!plato.prompt;
    return (
      <span className={`plato-foto vacia ${espera ? 'en-camino' : ''}`} title={plato.imagen_error || undefined}>
        {plato.nombre.charAt(0)}
        {espera && <small>{plato.imagen_error ? 'foto pendiente' : 'foto en camino'}</small>}
      </span>
    );
  }
  return <img className="plato-foto" src={url} alt="" loading="lazy" onError={() => setMal(true)} />;
}

/** Si hay platos sin foto, arranca la máquina de fotos (de a una, en la nube). */
function useFotosPendientes(platos: Plato[]) {
  const faltan = platos.some((p) => p.prompt && !p.imagen);
  useEffect(() => { if (faltan) void generarFotos(); }, [faltan]);
}

export function FormComida({ onListo }: { onListo: () => void }) {
  const { filas: platos } = usePlatos();
  const { filas: productos } = useProductos();
  const [momento, setMomento] = useState<Momento>(momentoSugerido());
  const [platoId, setPlatoId] = useState('');
  const [porciones, setPorciones] = useState('1');
  const [desc, setDesc] = useState('');
  const [prot, setProt] = useState('');
  const [kcal, setKcal] = useState('');
  useFotosPendientes(platos);
  const plato = platos.find((p) => p.id === platoId) ?? null;
  const falta = plato ? faltaPara(plato, productos) : [];

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const k = n(porciones) || 1;
    if (!plato && !desc.trim()) return;
    await registrarComida({
      fecha: hoy(), momento, plato_id: plato?.id ?? null,
      descripcion: plato ? `${plato.nombre}${k !== 1 ? ` ×${k}` : ''}` : desc.trim(),
      proteina: plato ? plato.proteina * k : n(prot), carbos: plato ? plato.carbos * k : 0,
      grasas: plato ? plato.grasas * k : 0, kcal: plato ? plato.kcal * k : n(kcal),
    }, plato, productos, k);
    onListo();
  }

  return (
    <form className="form" onSubmit={guardar}>
      <Campo etiqueta="Momento">
        <select value={momento} onChange={(e) => setMomento(e.target.value as Momento)}>
          {Object.entries(MOMENTOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Campo>
      <p className="subtitulo">Plato</p>
      <div className="platos-grilla" role="radiogroup" aria-label="Plato">
        {platos.map((p) => (
          <button type="button" key={p.id} role="radio" aria-checked={platoId === p.id}
            className={`plato-ficha ${platoId === p.id ? 'elegido' : ''}`} onClick={() => setPlatoId(platoId === p.id ? '' : p.id)}>
            <FotoPlato plato={p} />
            <strong>{p.nombre}</strong>
            <small>{Math.round(p.proteina)} g prot · {Math.round(p.kcal)} kcal</small>
          </button>
        ))}
        <button type="button" role="radio" aria-checked={!platoId} className={`plato-ficha otra ${!platoId ? 'elegido' : ''}`} onClick={() => setPlatoId('')}>
          <span className="plato-foto vacia">{Icono.mas}</span>
          <strong>Otra cosa</strong>
          <small>Escribirla</small>
        </button>
      </div>
      {plato ? (
        <>
          <Campo etiqueta="Porciones"><input inputMode="decimal" value={porciones} onChange={(e) => setPorciones(e.target.value)} /></Campo>
          <p className="nota">{plato.proteina * (n(porciones) || 1)} g de proteína · {plato.kcal * (n(porciones) || 1)} kcal. Se descuentan los ingredientes del stock.</p>
          {falta.length > 0 && <p className="texto-aviso nota">Según el stock te falta: {falta.map((f) => `${f.nombre} (${f.falta} ${f.unidad})`).join(', ')}. Si igual lo comiste, el stock queda en cero.</p>}
        </>
      ) : (
        <>
          <Campo etiqueta="Qué comiste"><input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Hamburguesa de delivery, yogur…" /></Campo>
          <div className="fila-campos">
            <Campo etiqueta="Proteína (g, aprox.)"><input inputMode="decimal" value={prot} onChange={(e) => setProt(e.target.value)} /></Campo>
            <Campo etiqueta="Calorías (aprox.)"><input inputMode="decimal" value={kcal} onChange={(e) => setKcal(e.target.value)} /></Campo>
          </div>
        </>
      )}
      <button className="btn btn-primario">Registrar (+10 XP)</button>
    </form>
  );
}

export function PantallaHoyComida() {
  const { filas: comidas } = useComidas();
  const { filas: extras } = useExtras();
  const { filas: metas, cargado: metasCargadas } = useMetas();
  const { filas: sesiones } = useSesiones();
  const { filas: platos } = usePlatos();
  const { filas: productos } = useProductos();
  const [nueva, setNueva] = useState(false);
  const entreno = entrenoHoy(sesiones);
  const meta = metasDelDia(metas, entreno);
  const t = totalesDia(comidas, hoy());
  const agua = extras.filter((x) => x.fecha === hoy() && x.tipo === 'agua').reduce((s, x) => s + Number(x.cantidad), 0);
  const deHoy = comidas.filter((c) => c.fecha === hoy());
  const supl = (metas[0]?.suplementos ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const tomados = new Set(extras.filter((x) => x.fecha === hoy() && x.tipo === 'suplemento').map((x) => x.nombre));
  const posibles = platos.filter((p) => p.ingredientes?.length && faltaPara(p, productos).length === 0);

  return (
    <div className="pila">
      <div className="barra-acciones">
        <p className="nota">{entreno ? 'Hoy entrenaste: la meta sube.' : 'Día de descanso: meta normal.'}</p>
        <button className="btn btn-primario" onClick={() => setNueva(true)}>{Icono.mas} Comida</button>
      </div>
      {metasCargadas && !metas.length && (
        <AConfigurar titulo="Tus metas están sin configurar" texto="Poné cuánta proteína, calorías y agua querés por día. Mientras tanto las cuentas usan valores generales."
          boton="Configurar mis metas" ruta="#/alimentacion/metas" />
      )}
      <div className="grilla-cifras">
        <Cifra etiqueta="Proteína" valor={`${Math.round(t.proteina)} / ${meta.proteina} g`} tono={t.proteina >= meta.proteina ? 'bien' : undefined} />
        <Cifra etiqueta="Calorías" valor={`${Math.round(t.kcal)} / ${meta.kcal}`} />
        <Cifra etiqueta="Agua" valor={`${(agua / 1000).toFixed(1)} / ${(meta.agua / 1000).toFixed(1)} L`} tono={agua >= meta.agua ? 'bien' : undefined} />
      </div>
      <Tarjeta titulo="Agua" accion={<div className="acciones">
        {[250, 500].map((ml) => <button key={ml} className="btn chico" onClick={() => crear<Extra>(TA.extras, { fecha: hoy(), tipo: 'agua', nombre: 'Agua', cantidad: ml })}>+{ml} ml</button>)}
      </div>}>
        <Medidor uso={Math.min(agua / meta.agua, 0.999)} color="var(--xp)" />
      </Tarjeta>
      {supl.length > 0 && (
        <Tarjeta titulo="Suplementos de hoy">
          <div className="acciones">
            {supl.map((s) => (
              <button key={s} className={`btn chico ${tomados.has(s) ? 'btn-primario' : ''}`} disabled={tomados.has(s)}
                onClick={() => crear<Extra>(TA.extras, { fecha: hoy(), tipo: 'suplemento', nombre: s, cantidad: 1 })}>
                {tomados.has(s) ? '✓ ' : ''}{s}
              </button>
            ))}
          </div>
        </Tarjeta>
      )}
      <Tarjeta titulo="Comidas de hoy">
        {deHoy.length === 0 ? <p className="nota">Todavía nada. Registrá lo que comés y suma a tus metas.</p> : (
          <ul className="lista">
            {deHoy.map((c) => (
              <li key={c.id} className="lista-item">
                <div className="crece"><strong>{c.descripcion}</strong><small className="nota">{MOMENTOS[c.momento]} · {Math.round(c.proteina)} g prot · {Math.round(c.kcal)} kcal</small></div>
                <button className="btn-icono" aria-label="Borrar" onClick={() => eliminar(TA.comidas, c.id)}>{Icono.borrar}</button>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
      {posibles.length > 0 && (
        <Tarjeta titulo="Con lo que hay en casa podés hacer">
          <ul className="lista">
            {posibles.sort((a, b) => b.proteina - a.proteina).map((p) => (
              <li key={p.id} className="lista-item"><div className="crece"><strong>{p.nombre}</strong><small className="nota">{p.proteina} g prot · {p.kcal} kcal · {p.minutos} min</small></div></li>
            ))}
          </ul>
        </Tarjeta>
      )}
      <Modal titulo="Registrar comida" abierto={nueva} onCerrar={() => setNueva(false)}>
        {nueva && <FormComida onListo={() => setNueva(false)} />}
      </Modal>
    </div>
  );
}

function FormPlato({ inicial, onListo }: { inicial?: Plato; onListo: () => void }) {
  const { filas: productos } = useProductos();
  const [nombre, setNombre] = useState(inicial?.nombre ?? '');
  const [ings, setIngs] = useState<Ingrediente[]>(inicial?.ingredientes ?? []);
  const [prot, setProt] = useState(String(inicial?.proteina ?? ''));
  const [carb, setCarb] = useState(String(inicial?.carbos ?? ''));
  const [gras, setGras] = useState(String(inicial?.grasas ?? ''));
  const [kcal, setKcal] = useState(String(inicial?.kcal ?? ''));
  const [min, setMin] = useState(String(inicial?.minutos ?? ''));
  const [prompt, setPrompt] = useState(inicial?.prompt ?? '');
  const [imagen, setImagen] = useState(inicial?.imagen ?? '');

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!nombre.trim()) return;
    const datos = { nombre: nombre.trim(), ingredientes: ings.filter((i) => i.producto_id && i.cantidad > 0), proteina: n(prot), carbos: n(carb), grasas: n(gras), kcal: n(kcal), minutos: n(min),
      // Solo si hay algo: así anda aunque la nube todavía no tenga las columnas nuevas.
      prompt: prompt.trim(),
      // Descripción nueva = foto nueva (salvo que pegues un link propio).
      imagen: imagen.trim() !== (inicial?.imagen ?? '') ? imagen.trim() : prompt.trim() !== (inicial?.prompt ?? '') ? '' : imagen.trim() };
    if (inicial) await modificar<Plato>(TA.platos, inicial.id, datos);
    else await crear<Plato>(TA.platos, datos);
    if (datos.prompt && !datos.imagen) void generarFotos();
    onListo();
  }

  return (
    <form className="form" onSubmit={guardar}>
      <Campo etiqueta="Nombre"><input autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} /></Campo>
      <p className="subtitulo">Ingredientes por porción (del stock)</p>
      {ings.map((i, k) => {
        const p = productos.find((x) => x.id === i.producto_id);
        return (
          <div key={k} className="fila-campos">
            <select value={i.producto_id} onChange={(e) => setIngs(ings.map((x, j) => (j === k ? { ...x, producto_id: e.target.value } : x)))}>
              <option value="">Elegí…</option>
              {productos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
            <div className="acciones" style={{ flexWrap: 'nowrap' }}>
              <input inputMode="decimal" value={i.cantidad || ''} placeholder={p?.unidad ?? 'cant.'}
                onChange={(e) => setIngs(ings.map((x, j) => (j === k ? { ...x, cantidad: n(e.target.value) } : x)))} />
              <button type="button" className="btn-icono" aria-label="Quitar" onClick={() => setIngs(ings.filter((_, j) => j !== k))}>{Icono.cerrar}</button>
            </div>
          </div>
        );
      })}
      <button type="button" className="btn chico" onClick={() => setIngs([...ings, { producto_id: '', cantidad: 0 }])}>{Icono.mas} Ingrediente</button>
      <div className="fila-campos">
        <Campo etiqueta="Proteína (g)"><input inputMode="decimal" value={prot} onChange={(e) => setProt(e.target.value)} /></Campo>
        <Campo etiqueta="Calorías"><input inputMode="decimal" value={kcal} onChange={(e) => setKcal(e.target.value)} /></Campo>
      </div>
      <div className="fila-campos">
        <Campo etiqueta="Carbohidratos (g)"><input inputMode="decimal" value={carb} onChange={(e) => setCarb(e.target.value)} /></Campo>
        <Campo etiqueta="Grasas (g)"><input inputMode="decimal" value={gras} onChange={(e) => setGras(e.target.value)} /></Campo>
      </div>
      <Campo etiqueta="Minutos de preparación"><input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} /></Campo>
      <Campo etiqueta="Foto: descripción para la IA" ayuda="Con esto se genera la foto una sola vez y queda guardada. Si la cambiás, se hace una nueva.">
        <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Two homemade burgers on potato buns with avocado…" />
      </Campo>
      <Campo etiqueta="Link de la foto" ayuda="Lo completa solo la IA. Podés pegar el link de una foto tuya.">
        <input value={imagen} onChange={(e) => setImagen(e.target.value)} placeholder="https://…" />
      </Campo>
      {inicial && (
        <div className="plato-vista">
          <FotoPlato key={inicial.imagen} plato={inicial} />
          {inicial.imagen_error && !inicial.imagen && <p className="nota">Pendiente: {inicial.imagen_error}</p>}
          {inicial.prompt && <button type="button" className="btn chico" onClick={() => void generarFotos(inicial.id)}>Hacer otra foto</button>}
        </div>
      )}
      <button className="btn btn-primario">Guardar</button>
      {inicial && <button type="button" className="btn btn-peligro ancho" onClick={async () => { if (await confirmar('¿Borrar este plato?')) { await eliminar(TA.platos, inicial.id); onListo(); } }}>{Icono.borrar} Borrar</button>}
    </form>
  );
}

export function PantallaPlatos() {
  const { filas: platos, cargado } = usePlatos();
  const { filas: productos } = useProductos();
  const [editando, setEditando] = useState<Plato | 'nuevo' | null>(null);
  useFotosPendientes(platos);
  return (
    <div className="pila">
      <div className="barra-acciones">
        <p className="nota">Tus platos con ingredientes y macros por porción (aproximados).</p>
        <button className="btn btn-primario" onClick={() => setEditando('nuevo')}>{Icono.mas} Plato</button>
      </div>
      {cargado && platos.length === 0 && <Vacio titulo="Sin platos"><p>Agregá los platos que hacés seguido, o elegilos en Ajustes → Configuración inicial.</p></Vacio>}
      {platos.length > 0 && (
        <Tarjeta>
          <ul className="lista">
            {platos.map((p) => {
              const falta = faltaPara(p, productos);
              return (
                <li key={p.id} className="lista-item">
                  <button className="boton-fila crece" onClick={() => setEditando(p)}>
                    <span className="plato-mini"><FotoPlato plato={p} /></span>
                    <div className="crece">
                      <strong>{p.nombre}</strong>
                      <small className="nota">{p.proteina} g prot · {p.carbos} g carb · {p.grasas} g grasa · {p.kcal} kcal{falta.length ? ` · falta ${falta.map((f) => f.nombre).join(', ')}` : ' · ✓ hay todo'}</small>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </Tarjeta>
      )}
      <Modal titulo={editando === 'nuevo' ? 'Nuevo plato' : 'Editar plato'} abierto={!!editando} onCerrar={() => setEditando(null)}>
        {editando && <FormPlato inicial={editando === 'nuevo' ? undefined : editando} onListo={() => setEditando(null)} />}
      </Modal>
    </div>
  );
}

export function PantallaMetas() {
  const { filas: metas } = useMetas();
  const m = metas[0] ?? METAS_BASE;
  const [v, setV] = useState({
    pe: String(m.proteina_entreno), pd: String(m.proteina_descanso), ke: String(m.kcal_entreno),
    kd: String(m.kcal_descanso), agua: String(m.agua_ml), supl: m.suplementos,
  });
  const [msg, setMsg] = useState('');
  return (
    <Tarjeta titulo="Metas diarias">
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        await guardarMetas(metas, { proteina_entreno: n(v.pe), proteina_descanso: n(v.pd), kcal_entreno: n(v.ke), kcal_descanso: n(v.kd), agua_ml: n(v.agua), suplementos: v.supl });
        setMsg('Guardado.');
      }}>
        <p className="nota">Valores de arranque para ganar masa (~1,8 g de proteína por kilo). Cuando hagas la medición corporal los ajustamos a tu peso.</p>
        <div className="fila-campos">
          <Campo etiqueta="Proteína día de entreno (g)"><input inputMode="numeric" value={v.pe} onChange={(e) => setV({ ...v, pe: e.target.value })} /></Campo>
          <Campo etiqueta="Proteína día de descanso (g)"><input inputMode="numeric" value={v.pd} onChange={(e) => setV({ ...v, pd: e.target.value })} /></Campo>
        </div>
        <div className="fila-campos">
          <Campo etiqueta="Calorías día de entreno"><input inputMode="numeric" value={v.ke} onChange={(e) => setV({ ...v, ke: e.target.value })} /></Campo>
          <Campo etiqueta="Calorías día de descanso"><input inputMode="numeric" value={v.kd} onChange={(e) => setV({ ...v, kd: e.target.value })} /></Campo>
        </div>
        <Campo etiqueta="Agua por día (ml)"><input inputMode="numeric" value={v.agua} onChange={(e) => setV({ ...v, agua: e.target.value })} /></Campo>
        <Campo etiqueta="Suplementos diarios" ayuda="Separados por coma. Ej: Creatina, Proteína en polvo">
          <input value={v.supl} onChange={(e) => setV({ ...v, supl: e.target.value })} />
        </Campo>
        <button className="btn btn-primario">Guardar metas</button>
        {msg && <p className="nota">{msg}</p>}
      </form>
    </Tarjeta>
  );
}
