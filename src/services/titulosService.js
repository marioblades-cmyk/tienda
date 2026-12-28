import { supabase } from './supabase';
import { claveTitulo, mismoTomo, actualizarTitulos } from '../utils/fichasRepetidas';

// Pedidos, confirmaciones y recepciones se cruzan por título. Cuando el distribuidor renombra un tomo
// hay que cambiarlo en todos lados a la vez, o lo que ya estaba pedido deja de encontrarse al llegar.

const ID_TITULOS = 'titulos_anteriores'; // app_state: { claveTitulo(anterior): product_id }

const verificar = ({ data, error }) => {
    if (error) throw error;
    return data || [];
};

const enTandas = async (lista, tamano, tarea) => {
    for (let i = 0; i < lista.length; i += tamano) {
        await Promise.all(lista.slice(i, i + tamano).map(tarea));
    }
};

async function leerTitulosAnteriores() {
    const { data, error } = await supabase.from('app_state').select('data').eq('id', ID_TITULOS).maybeSingle();
    if (error) throw error;
    return data?.data || {};
}

/**
 * Lleva el título nuevo de cada tomo a pedidos de clientes sin entregar, pedidos cargados,
 * confirmaciones y recepciones. Se puede repetir sin problema si se corta a la mitad.
 * @param {Array} renombradas - [{ id, product_id, antes, ahora }]
 */
export async function propagarTitulos(renombradas) {
    if (!renombradas || renombradas.length === 0) return;

    const anteriores = await leerTitulosAnteriores();
    renombradas.forEach(r => { anteriores[claveTitulo(r.antes)] = r.product_id; });
    verificar(await supabase.from('app_state').upsert({ id: ID_TITULOS, data: anteriores }).select('id'));

    const tituloNuevo = {};
    renombradas.forEach(r => { tituloNuevo[claveTitulo(r.antes)] = r.ahora; });

    const confirmaciones = verificar(await supabase.from('master_confirmaciones').select('id, datos_json'));
    await enTandas(confirmaciones, 5, async (conf) => {
        if (!Array.isArray(conf.datos_json)) return;
        const { items, cambios } = actualizarTitulos(conf.datos_json, tituloNuevo);
        if (cambios > 0) {
            verificar(await supabase.from('master_confirmaciones').update({ datos_json: items }).eq('id', conf.id).select('id'));
        }
    });

    await enTandas(renombradas, 5, async (r) => {
        const pedidos = verificar(await supabase.from('cliente_items')
            .select('id, titulo').eq('catalog_id', r.id).neq('estado', 'ENTREGADO'));
        // Un pedido puede estar enganchado por error a la ficha de otro tomo: ese no se toca.
        const ids = pedidos.filter(p => p.titulo !== r.ahora && mismoTomo(p.titulo, r.ahora)).map(p => p.id);
        if (ids.length > 0) {
            verificar(await supabase.from('cliente_items').update({ titulo: r.ahora }).in('id', ids).select('id'));
        }
        verificar(await supabase.from('pedido_items').update({ titulo: r.ahora }).eq('titulo', r.antes).select('id'));
        verificar(await supabase.from('pedido_items_recepcion').update({ titulo: r.ahora }).eq('titulo', r.antes).select('id'));
    });
}

/**
 * Para una confirmación que llega con nombres anteriores: devuelve los ítems con el título actual del catálogo.
 */
export async function conTitulosActuales(items) {
    const anteriores = await leerTitulosAnteriores();
    const conCambio = (items || []).filter(i => anteriores[claveTitulo(i.titulo)]);
    if (conCambio.length === 0) return items;

    const productIds = [...new Set(conCambio.map(i => anteriores[claveTitulo(i.titulo)]))];
    const fichas = [];
    for (let i = 0; i < productIds.length; i += 100) {
        fichas.push(...verificar(await supabase.from('catalogo_productos')
            .select('product_id, titulo').in('product_id', productIds.slice(i, i + 100))));
    }
    const tituloPorId = Object.fromEntries(fichas.map(f => [f.product_id, f.titulo]));

    const tituloNuevo = {};
    conCambio.forEach(i => {
        const actual = tituloPorId[anteriores[claveTitulo(i.titulo)]];
        if (actual) tituloNuevo[claveTitulo(i.titulo)] = actual;
    });
    return actualizarTitulos(items, tituloNuevo).items;
}
