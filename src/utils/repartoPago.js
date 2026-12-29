const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Reparte un monto entre los ítems, en orden, sin pasar la deuda de cada uno.
// Lo que sobra no se asigna: queda como crédito del cliente.
export const repartirMonto = (items, monto) => {
    let resto = Math.max(0, r2(monto));
    const out = {};
    for (const it of items) {
        const deuda = Math.max(0, r2(Number(it.precio_venta || 0) - Number(it.monto_pagado || 0)));
        const aplicar = Math.min(deuda, resto);
        out[it.id] = aplicar > 0 ? aplicar : '';
        resto = r2(resto - aplicar);
    }
    return out;
};

// true si a los ítems se les asigna más plata de la que entró
export const asignaDeMas = (asignaciones, monto) =>
    r2(asignaciones.reduce((s, a) => s + Number(a.aplicar || 0), 0)) > r2(monto);
