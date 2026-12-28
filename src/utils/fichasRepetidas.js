// El product_id de una ficha sale de su título, así que cuando el distribuidor renombra un tomo
// ("ONE PIECE 25" → "ONE PIECE 025") el catálogo lo tomaba como un libro nuevo y creaba una ficha
// repetida, separando stock, imagen y precio. Estas funciones permiten reconocerlo por ISBN.

const numeros = (titulo) => (String(titulo || '').match(/\d+/g) || []).map(Number);

export const claveTitulo = (titulo) => String(titulo || '').toLowerCase().replace(/\s+/g, ' ').trim();

const limpiarIsbn = (valor) => {
    const digitos = String(valor || '').replace(/\D/g, '');
    return digitos.length === 13 ? digitos : '';
};

/**
 * Hay ISBN mal cargados que comparten tomos distintos. Dos títulos son del mismo tomo
 * si los números de uno están todos en el otro (o si alguno no trae número).
 */
export function mismoTomo(tituloA, tituloB) {
    const a = numeros(tituloA);
    const b = numeros(tituloB);
    return a.every(n => b.includes(n)) || b.every(n => a.includes(n));
}

/**
 * Cambia el product_id de los ítems del Excel que ya tienen ficha con otro título,
 * para que la sincronización actualice esa ficha en vez de crear una nueva.
 * Modifica `analysis` y devuelve la lista de fichas renombradas.
 */
export function reutilizarFichas(analysis, fichas) {
    const hojas = Object.entries(analysis).filter(([, data]) => Array.isArray(data?.items));
    const idsEnCatalogo = new Set(fichas.map(f => f.product_id));
    const idsUsados = new Set(hojas.flatMap(([, data]) => data.items.map(i => i.product_id)));

    const fichasPorIsbn = {};
    fichas.forEach(f => {
        const isbn = limpiarIsbn(f.ean_oficial);
        if (isbn) (fichasPorIsbn[isbn] = fichasPorIsbn[isbn] || []).push(f);
    });

    const renombradas = [];
    hojas.forEach(([editorial, data]) => {
        data.items.forEach(item => {
            const isbn = limpiarIsbn(item.ean_oficial);
            if (!isbn || idsEnCatalogo.has(item.product_id)) return;

            const candidatas = (fichasPorIsbn[isbn] || []).filter(f =>
                f.product_id &&
                !idsUsados.has(f.product_id) && // ese título sigue en el Excel: es otro libro
                String(f.editorial || '').toLowerCase() === editorial.toLowerCase() &&
                mismoTomo(f.titulo, item.titulo)
            );
            if (candidatas.length === 0) return;

            const ficha = candidatas.find(f => (f.stock_fisico || 0) > 0) || candidatas[0];
            idsUsados.add(ficha.product_id);
            renombradas.push({ id: ficha.id, product_id: ficha.product_id, antes: ficha.titulo, ahora: item.titulo });
            item.product_id = ficha.product_id;
            item.titulo_cambiado = true;
        });
    });
    return renombradas;
}

/**
 * Pasa al título nuevo los ítems que vienen con uno anterior.
 * `tituloNuevo` es un objeto { claveTitulo(anterior): títuloActual }.
 */
export function actualizarTitulos(items, tituloNuevo) {
    let cambios = 0;
    const actualizados = (items || []).map(item => {
        const nuevo = tituloNuevo[claveTitulo(item.titulo)];
        if (!nuevo || nuevo === item.titulo) return item;
        cambios++;
        return { ...item, titulo: nuevo };
    });
    return { items: actualizados, cambios };
}
