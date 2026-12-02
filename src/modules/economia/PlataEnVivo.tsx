import { useState } from 'react';
import { dinero, fechaCorta, parsearMonto } from '../../core/format';
import { ir } from '../../core/router';
import { Campo, Modal, Tarjeta } from '../../ui/ui';
import { useTarjetas } from '../tablero/modelo';
import { FormMovimiento } from './FormMovimiento';
import { TIPOS_CUENTA, useCuentas, useMovimientos, type Movimiento } from './modelo';
import {
  ajustarDiferencia, cargadosTarde, faltaCargar, fechaDeCuadre, guardarCuadre, plataEnVivo, useCuadres, type Vivo,
} from './plataVivo';

/** "LIFE tiene $1.201 de menos" / "de más". */
export function textoDiferencia(v: Vivo): string {
  return `LIFE tiene ${dinero(Math.abs(v.sinExplicar), v.cuenta.moneda)} de ${v.sinExplicar > 0 ? 'menos' : 'más'}`;
}

function Caja({ v, movs }: { v: Vivo; movs: Movimiento[] }) {
  const [ver, setVer] = useState(false);
  const tarde = v.sinExplicar ? cargadosTarde(v.cuenta, movs, v.ultimo) : [];
  return (
    <li className="vivo-caja">
      <div className="vivo-top">
        <div className="crece"><strong>{v.cuenta.nombre}</strong><small className="nota">{TIPOS_CUENTA[v.cuenta.tipo]}</small></div>
        <span className={`vivo-monto num ${v.deberia < 0 ? 'texto-critico' : ''}`}>{dinero(v.deberia, v.cuenta.moneda)}</span>
      </div>
      {v.ultimo ? (
        <>
          <div className="vivo-linea"><span>Real al {fechaCorta(v.ultimo.fecha)}</span><b>{dinero(v.ultimo.real, v.cuenta.moneda)}</b></div>
          {v.entro > 0 && <div className="vivo-linea"><span>Entró desde entonces</span><b className="vivo-mas">+ {dinero(v.entro, v.cuenta.moneda)}</b></div>}
          {v.salio > 0 && <div className="vivo-linea"><span>Salió desde entonces</span><b className="vivo-menos">− {dinero(v.salio, v.cuenta.moneda)}</b></div>}
          {v.sinExplicar ? (
            <div className="vivo-dif">
              <span className="estado estado-aviso">● {textoDiferencia(v)}</span>
              <small className="nota">Puede ser algo sin cargar{v.sinExplicar > 0 ? ' (o rendimientos)' : ''}. {tarde.length ? `Ya cargaste ${tarde.length} con fecha de antes del cuadre.` : ''}</small>
              <div className="vivo-botones">
                {v.desde.length > 0 && <button className="btn" onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : `Ver lo cargado después (${v.desde.length})`}</button>}
                <button className="btn" onClick={() => ajustarDiferencia(v)}>Ajustar la diferencia</button>
              </div>
            </div>
          ) : <span className="estado estado-ok">✓ Coincide con lo cargado</span>}
          {ver && (
            <ul className="vivo-movs">
              {v.desde.length === 0 && <li className="nota">Nada cargado después del {fechaCorta(v.ultimo.fecha)}.</li>}
              {v.desde.slice(0, 12).map((m) => (
                <li key={m.id}><span className="nota">{fechaCorta(m.fecha)}</span> <span className="crece">{m.descripcion || m.tipo}</span>
                  <b className={m.tipo === 'ingreso' ? 'vivo-mas' : 'vivo-menos'}>{m.tipo === 'ingreso' ? '+' : '−'} {dinero(m.monto, v.cuenta.moneda)}</b></li>
              ))}
            </ul>
          )}
        </>
      ) : <small className="nota">Según lo cargado. Cuadralo con lo real para que Timón lo siga en vivo.</small>}
    </li>
  );
}

function FormCuadrar({ vivos, onListo }: { vivos: Vivo[]; onListo: () => void }) {
  const [valores, setValores] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const fecha = fechaDeCuadre();
  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    const cargados = vivos.filter((v) => (valores[v.cuenta.id] ?? '').trim());
    if (!cargados.length) return setError('Escribí al menos una caja.');
    for (const v of cargados) {
      const n = parsearMonto(valores[v.cuenta.id]);
      if (Number.isNaN(n)) return setError(`${v.cuenta.nombre}: no es un número.`);
    }
    for (const v of cargados) await guardarCuadre(v.cuenta.id, parsearMonto(valores[v.cuenta.id]), fecha);
    onListo();
  }
  return (
    <form className="form" onSubmit={guardar}>
      <p className="nota">Lo que ves en la app o en la billetera ahora. Vale como lo real hasta el {fechaCorta(fecha)} (antes de las 14 h cuenta como lo de ayer).</p>
      {vivos.map((v) => (
        <Campo key={v.cuenta.id} etiqueta={v.cuenta.nombre} ayuda={`En LIFE: ${dinero(v.libro, v.cuenta.moneda)}`}>
          <input inputMode="decimal" value={valores[v.cuenta.id] ?? ''} placeholder={String(Math.round(v.libro))}
            onChange={(e) => setValores({ ...valores, [v.cuenta.id]: e.target.value })} />
        </Campo>
      ))}
      {error && <p className="error">{error}</p>}
      <button className="btn btn-primario">Guardar lo real</button>
    </form>
  );
}

/** Tarjeta "¿Cuánto debería haber?" de Plata: cada caja en vivo + lo que falta cargar. */
export function TarjetaPlataEnVivo() {
  const { filas: cuentas } = useCuentas();
  const { filas: movs } = useMovimientos();
  const { filas: cuadres, enNube } = useCuadres();
  const { filas: tarjetas } = useTarjetas();
  const [cuadrar, setCuadrar] = useState(false);
  const [gasto, setGasto] = useState(false);
  const vivos = cuentas.filter((c) => !c.archivada).map((c) => plataEnVivo(c, movs, cuadres));
  const faltan = faltaCargar(tarjetas);
  return (
    <Tarjeta titulo="¿Cuánto debería haber?" accion={<button className="btn-link" onClick={() => setCuadrar(true)}>Cuadrar con lo real</button>}>
      <ul className="vivo">{vivos.map((v) => <Caja key={v.cuenta.id} v={v} movs={movs} />)}</ul>
      {faltan.length > 0 && (
        <div className="vivo-falta">
          <span>⚠ Falta cargar {faltan.map((t) => <b key={t.id}>{t.titulo.replace(/^cargar\s+/i, '')}</b>).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, ', ', x] : [x]), [])}: lo que debería haber da de más hasta que lo cargues.</span>
          <div className="vivo-botones">
            <button className="btn btn-primario" onClick={() => setGasto(true)}>Cargar gasto</button>
            <button className="btn" onClick={() => ir('tablero')}>Ver en el Tablero</button>
          </div>
        </div>
      )}
      {!enNube && cuadres.length > 0 && <small className="nota">Los cuadres quedan en este aparato hasta activar la tabla en la nube.</small>}
      <Modal titulo="Cuadrar con lo real" abierto={cuadrar} onCerrar={() => setCuadrar(false)}>
        <FormCuadrar vivos={vivos} onListo={() => setCuadrar(false)} />
      </Modal>
      <Modal titulo="Nuevo movimiento" abierto={gasto} onCerrar={() => setGasto(false)}>
        <FormMovimiento onListo={() => setGasto(false)} />
      </Modal>
    </Tarjeta>
  );
}
