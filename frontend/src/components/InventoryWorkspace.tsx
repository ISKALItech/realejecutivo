import { useMemo, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  ClipboardCheck,
  Download,
  Package,
  Search,
  Truck,
  TriangleAlert,
} from "lucide-react";
import type { Catalogs } from "../catalogs";
import type { Workbench } from "../requests";
import type { ReportPeriod } from "../report-dates";
import {
  inventoryPosition,
  inventoryReport,
  movementCsv,
  movementLabels,
  type MovementKind,
} from "../inventory-report";
import { Modal } from "./Modal";

const qty = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 3 });
const mxn = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
});
const money = (cents: number) => mxn.format(cents / 100);
const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es-MX")
    .trim();
export type StockShortcut = {
  id: string;
  kind: "entry" | "history" | "count";
  token: number;
};

export function WarehouseHome({
  catalogs,
  data,
  onProduct,
  onOrder,
  onReport,
}: {
  catalogs: Catalogs;
  data: Workbench;
  onProduct: (id: string, kind: StockShortcut["kind"]) => void;
  onOrder: (id: string) => void;
  onReport?: () => void;
}) {
  const p = useMemo(() => inventoryPosition(catalogs, data), [catalogs, data]);
  const [action, setAction] = useState<"entry" | "count" | null>(null);
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState<"orders" | "restock">("orders");
  const [limit, setLimit] = useState(5);
  const [productLimit, setProductLimit] = useState(12);
  const hits = catalogs.products.filter((v) =>
    normalize(`${v.name} ${v.sku} ${v.location ?? ""}`).includes(
      normalize(search),
    ),
  );
  const vehicleNames = Object.fromEntries(
    catalogs.vehicles.map((v) => [v.id, v.fleetNumber]),
  );
  const begin = (kind: "entry" | "count") => {
    setSearch("");
    setProductLimit(12);
    setAction(kind);
  };
  const open = (kind: "orders" | "restock") => {
    setMode(kind);
    setLimit(5);
  };
  return (
    <section className="card inventory-home">
      <div className="inventory-banner">
        <div>
          <span className="dash-overline">ALMACÉN · OPERACIÓN DIARIA</span>
          <h2>¿Qué necesitas hacer?</h2>
          <p>
            Recibe material, surte desde la orden o cuenta sin cambiar un saldo
            a mano.
          </p>
        </div>
        <button
          className="text-button"
          onClick={() => {
            const target = document.getElementById("warehouse-catalog");
            target?.focus({ preventScroll: true });
            target?.scrollIntoView?.({ block: "start" });
          }}
        >
          Ir al catálogo <ArrowRight aria-hidden="true" size={16} />
        </button>
        {p.shortages > 0 && (
          <span className="inventory-attention">
            <TriangleAlert aria-hidden="true" size={17} />{" "}
            {qty.format(p.shortages)} {p.shortages === 1 ? "artículo con faltante" : "artículos con faltante"}
          </span>
        )}
      </div>
      <div className="inventory-actions">
        <button className="button primary" onClick={() => begin("entry")}>
          <ArrowDownToLine aria-hidden="true" size={20} /> Recibir material
        </button>
        <button className="button secondary" onClick={() => open("orders")}>
          <Truck aria-hidden="true" size={20} /> Surtir una orden
        </button>
        <button className="button secondary" onClick={() => begin("count")}>
          <ClipboardCheck aria-hidden="true" size={20} /> Hacer conteo
        </button>
      </div>
      <div
        className="order-category-tabs inventory-tabs"
        role="group"
        aria-label="Prioridades de almacén"
      >
        <button
          className={mode === "orders" ? "selected" : ""}
          aria-pressed={mode === "orders"}
          onClick={() => open("orders")}
        >
          Por surtir <strong>{p.pendingOrders.length}</strong>
        </button>
        <button
          className={mode === "restock" ? "selected" : ""}
          aria-pressed={mode === "restock"}
          onClick={() => open("restock")}
        >
          Por reponer <strong>{p.reorder.length}</strong>
        </button>
      </div>
      {mode === "orders" ? (
        <>
          {!p.pendingOrders.length && (
            <p>No hay órdenes abiertas con materiales pendientes.</p>
          )}
          {p.pendingOrders
            .slice(0, limit)
            .map(({ order, requested, ordered }) => (
              <button
                className="inventory-list-button"
                key={order.id}
                onClick={() => onOrder(order.id)}
              >
                <span>
                  <strong>
                    {order.number} ·{" "}
                    {vehicleNames[order.form.busId] ?? order.form.busId}
                  </strong>
                  <small>
                    {requested} artículos de stock pendientes
                    {ordered > 0
                      ? ` · ${ordered} piezas por pedido pendientes`
                      : ""}
                  </small>
                </span>
                <ArrowRight aria-hidden="true" size={18} />
              </button>
            ))}
          {p.pendingOrders.length > limit && (
            <button
              className="button secondary"
              onClick={() => setLimit((v) => v + 10)}
            >
              Ver más órdenes ({p.pendingOrders.length - limit})
            </button>
          )}
        </>
      ) : (
        <>
          <p>
            Proyectado = existencia menos lo pendiente de surtir. La sugerencia
            no reserva ni compra.
          </p>
          {!p.reorder.length && (
            <p>No hay faltantes ni alertas según los mínimos configurados.</p>
          )}
          {p.reorder.slice(0, limit).map((r) => (
            <article className="inventory-status-row" key={r.product.id}>
              <div>
                <strong>{r.product.name}</strong>
                <small>
                  {r.product.sku} · {r.product.location || "Sin ubicación"}
                </small>
                <small>
                  {qty.format(r.physical)} {r.product.unit} en existencia ·{" "}
                  {qty.format(r.pending)} por surtir · {qty.format(r.projected)}{" "}
                  proyectado
                </small>
              </div>
              <div>
                <span className={`badge ${r.shortage > 0 ? "red" : "amber"}`}>
                  {r.shortage > 0
                    ? `Faltan ${qty.format(r.shortage)} ${r.product.unit}`
                    : "En o bajo mínimo proyectado"}
                </span>
                {r.suggested > 0 && (
                  <small>
                    Sugerencia: {qty.format(r.suggested)} {r.product.unit}
                  </small>
                )}
                <button
                  className="text-button"
                  onClick={() => onProduct(r.product.id, "history")}
                >
                  Ver historial
                </button>
              </div>
            </article>
          ))}
          {p.reorder.length > limit && (
            <button
              className="button secondary"
              onClick={() => setLimit((v) => v + 10)}
            >
              Ver más artículos ({p.reorder.length - limit})
            </button>
          )}
        </>
      )}
      {onReport && (
        <button className="dash-link" onClick={onReport}>
          Ver reporte de almacén <ArrowRight aria-hidden="true" size={17} />
        </button>
      )}
      {action && (
        <Modal
          title={action === "entry" ? "Recibir material" : "Hacer conteo"}
          onClose={() => setAction(null)}
        >
          <p>Busca por código, nombre o ubicación.</p>
          <label className="field">
            Buscar artículo
            <div className="input-icon">
              <Search aria-hidden="true" size={18} />
              <input
                autoFocus
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setProductLimit(12);
                }}
              />
            </div>
          </label>
          {!hits.length && (
            <p>
              {catalogs.products.length
                ? "No hay coincidencias."
                : "Da de alta un artículo en el catálogo para comenzar."}
            </p>
          )}
          <div className="inventory-picker">
            {hits.slice(0, productLimit).map((v) => (
              <button
                key={v.id}
                className="inventory-list-button"
                onClick={() => {
                  setAction(null);
                  onProduct(v.id, action);
                }}
              >
                <span>
                  <strong>{v.name}</strong>
                  <small>
                    {v.sku} · {v.location || "Sin ubicación"} · {v.unit}
                  </small>
                </span>
                <ArrowRight aria-hidden="true" size={18} />
              </button>
            ))}
          </div>
          {hits.length > productLimit && (
            <button
              className="button secondary"
              onClick={() => setProductLimit((n) => n + 12)}
            >
              Ver más artículos
            </button>
          )}
        </Modal>
      )}
    </section>
  );
}

function Ranking({
  title,
  items,
  onOpen,
  action,
}: {
  title: string;
  items: { id: string; label: string; cents: number }[];
  onOpen?: (id: string) => void;
  action?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, 5);
  const scale = Math.max(1, ...shown.map((v) => Math.abs(v.cents)));
  return (
    <section className="dash-card inventory-ranking">
      <h3>{title}</h3>
      {!items.length && <p>Sin movimientos en este periodo.</p>}
      <ul>
        {shown.map((v) => (
          <li key={v.id}>
            <div>
              <span>{v.label}</span>
              <strong>{money(v.cents)}</strong>
            </div>
            <span className="inventory-bar" aria-hidden="true">
              <span
                className={v.cents < 0 ? "negative" : ""}
                style={{ width: `${(Math.abs(v.cents) / scale) * 100}%` }}
              />
            </span>
            {onOpen && (
              <button className="text-button" onClick={() => onOpen(v.id)}>
                {action}
              </button>
            )}
          </li>
        ))}
      </ul>
      {items.length > 5 && (
        <button
          className="button secondary"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Ver menos" : `Ver todos (${items.length})`}
        </button>
      )}
    </section>
  );
}

export function InventoryReport({
  catalogs,
  data,
  onOrder,
}: {
  catalogs: Catalogs;
  data: Workbench;
  onOrder: (id: string) => void;
}) {
  const [period, setPeriod] = useState<ReportPeriod>("30");
  const [tab, setTab] = useState<"summary" | "ledger">("summary");
  const [kind, setKind] = useState<"all" | MovementKind>("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(25);
  const report = useMemo(
    () => inventoryReport(catalogs, data, period),
    [catalogs, data, period],
  );
  const rows = report.movements.filter(
    (row) =>
      (kind === "all" || row.kind === kind) &&
      normalize(`${row.sku} ${row.name} ${row.reference}`).includes(
        normalize(search),
      ),
  );
  const displayValue = report.position.priced
    ? money(report.position.stockValue)
    : "Sin valor calculado";
  const exportRows = () => {
    const blob = new Blob([movementCsv(rows)], {
      type: "text/csv;charset=utf-8;",
    });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = "Real-Ejecutivo-Movimientos-Almacen.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  return (
    <div className="admin-dashboard inventory-report">
      <div className="dash-intro" aria-label="Inventario al día">
        <div>
          <span className="dash-overline">COMPRAS · CONSUMO · EXISTENCIAS</span>
          <h2>Decisiones de almacén</h2>
          <p>
            Comprar material, entregarlo al taller y tenerlo en el estante son
            tres cosas distintas.
          </p>
        </div>
        <div className="dash-trip-live">
          <Package aria-hidden="true" size={25} />
          <div>
            <strong>{displayValue}</strong>
            <small>
              Valor estimado hoy · {report.position.priced}/
              {report.position.positive} artículos con stock y costo de
              referencia
            </small>
          </div>
        </div>
      </div>
      <div className="inventory-report-controls">
        <div
          className="order-category-tabs inventory-tabs"
          role="group"
          aria-label="Vista del reporte"
        >
          <button
            className={tab === "summary" ? "selected" : ""}
            aria-pressed={tab === "summary"}
            onClick={() => setTab("summary")}
          >
            Resumen
          </button>
          <button
            className={tab === "ledger" ? "selected" : ""}
            aria-pressed={tab === "ledger"}
            onClick={() => setTab("ledger")}
          >
            Movimientos
          </button>
        </div>
        <label className="field">
          Periodo de movimientos
          <select
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value as ReportPeriod);
              setLimit(25);
            }}
          >
            <option value="30">Últimos 30 días</option>
            <option value="90">Últimos 90 días</option>
            <option value="all">Todo el historial</option>
          </select>
        </label>
      </div>
      {tab === "summary" ? (
        <>
          <div className="dash-pair">
            <section className="dash-card">
              <h3>Compras recibidas</h3>
              <p>
                No equivalen a pagos bancarios. Inventario inicial y entradas
                antiguas se muestran aparte.
              </p>
              <dl className="dash-metrics">
                <div>
                  <dt>Compras clasificadas ({report.purchaseCount})</dt>
                  <dd>{money(report.purchases)}</dd>
                </div>
                <div>
                  <dt>Inventario inicial recibido</dt>
                  <dd>{money(report.opening)}</dd>
                </div>
                <div>
                  <dt>Otras entradas</dt>
                  <dd>{money(report.other)}</dd>
                </div>
                <div>
                  <dt>
                    Históricas sin clasificar ({report.unclassifiedCount})
                  </dt>
                  <dd>{money(report.unclassified)}</dd>
                </div>
              </dl>
            </section>
            <section className="dash-card">
              <h3>Material entregado a órdenes</h3>
              <p>
                A costo registrado al confirmar el movimiento. No incluye
                combustible, compras por pedido ni mano de obra.
              </p>
              <dl className="dash-metrics">
                <div>
                  <dt>Entregas</dt>
                  <dd>{money(report.issued)}</dd>
                </div>
                <div>
                  <dt>Menos devoluciones</dt>
                  <dd>{money(report.returned)}</dd>
                </div>
                <div>
                  <dt>Más correcciones de devolución</dt>
                  <dd>{money(report.corrected)}</dd>
                </div>
                <div>
                  <dt>Costo neto confirmado</dt>
                  <dd>{money(report.net)}</dd>
                </div>
              </dl>
            </section>
          </div>
          <div className="dash-pair">
            <Ranking title="Consumo neto por unidad" items={report.units} />
            <Ranking title="Consumo neto por artículo" items={report.items} />
            <Ranking
              title="Consumo neto por orden"
              items={report.orders}
              onOpen={onOrder}
              action="Abrir orden"
            />
            <Ranking title="Compras por proveedor" items={report.suppliers} />
          </div>
          <section className="dash-card">
            <h3>Cambios de precio por artículo</h3>
            <p>
              Compara las dos compras documentadas más recientes. La última debe
              estar en el periodo. Confirma que proveedor, presentación y
              condiciones sean comparables.
            </p>
            {!report.priceChanges.length && (
              <p>
                Sin cambios comparables; se necesitan dos compras clasificadas
                del mismo artículo.
              </p>
            )}
            {report.priceChanges
              .slice(0, 5)
              .map(({ product, previous, last, change }) => (
                <div className="inventory-status-row" key={product.id}>
                  <div>
                    <strong>
                      {product.sku} · {product.name}
                    </strong>
                    <small>
                      {previous.supplier} ({previous.occurredOn}) →{" "}
                      {last.supplier} ({last.occurredOn})
                    </small>
                  </div>
                  <div>
                    <strong>
                      {mxn.format(previous.unitCost)} →{" "}
                      {mxn.format(last.unitCost)} / {product.unit}
                    </strong>
                    <small>
                      {change > 0 ? "+" : ""}
                      {qty.format(change)}%
                    </small>
                  </div>
                </div>
              ))}
          </section>
          <section className="dash-card">
            <h3>Cuadra el inventario antes de comprar</h3>
            <p>
              Se compara contra el último costo de entrada registrado y no
              sustituye una valoración contable. Se excluyen artículos sin costo
              positivo de referencia y saldos negativos.
            </p>
            <dl className="dash-metrics">
              <div>
                <dt>Artículos con faltante frente a órdenes</dt>
                <dd>{report.position.shortages}</dd>
              </div>
              <div>
                <dt>Artículos en o bajo mínimo proyectado</dt>
                <dd>{report.position.rows.filter((r) => r.below).length}</dd>
              </div>
              <div>
                <dt>Artículos por encima de su máximo</dt>
                <dd>{report.position.rows.filter((r) => r.upper).length}</dd>
              </div>
              <div>
                <dt>Saldos negativos que requieren revisión</dt>
                <dd>{report.position.negative}</dd>
              </div>
              <div>
                <dt>Conteos con diferencia / conteos realizados</dt>
                <dd>
                  {report.countChanges} / {report.countChecks}
                </dd>
              </div>
              <div>
                <dt>Con stock y sin entrega registrada en 90 días</dt>
                <dd>{report.withoutRecentUse.length}</dd>
              </div>
            </dl>
            {report.withoutRecentUse.slice(0, 5).map((r) => (
              <div className="inventory-status-row" key={r.product.id}>
                <strong>
                  {r.product.sku} · {r.product.name}
                </strong>
                <span>
                  {qty.format(r.physical)} {r.product.unit} ·{" "}
                  {r.stockValue == null
                    ? "Sin costo de referencia"
                    : money(r.stockValue)}
                </span>
              </div>
            ))}
            <small>
              Sin registro reciente no significa que el artículo sobre: revisa
              si es un repuesto crítico y si falta capturar movimientos.
            </small>
          </section>
        </>
      ) : (
        <section className="dash-card">
          <div className="section-heading">
            <div>
              <h3>Historial de movimientos</h3>
              <p>
                Fecha de recepción para entradas; fecha del registro en Tijuana
                para entregas, devoluciones y conteos.
              </p>
            </div>
            <button
              className="button secondary"
              disabled={!rows.length}
              onClick={exportRows}
            >
              <Download aria-hidden="true" size={17} /> Descargar CSV
            </button>
          </div>
          <div className="field-grid inventory-ledger-filters">
            <label className="field">
              Artículo, folio o unidad
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setLimit(25);
                }}
              />
            </label>
            <label className="field">
              Tipo de movimiento
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as typeof kind);
                  setLimit(25);
                }}
              >
                <option value="all">Todos</option>
                {Object.entries(movementLabels).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!rows.length && <p>Sin movimientos para estos filtros.</p>}
          {!!rows.length && (
            <div
              className="table-scroll inventory-ledger"
              role="region"
              aria-label="Movimientos de almacén, tabla desplazable"
              tabIndex={0}
            >
              <table className="data-table">
                <thead>
                  <tr>
                    {[
                      "Fecha",
                      "Movimiento",
                      "Artículo",
                      "Cambio de saldo",
                      "Importe MXN",
                      "Referencia / registró",
                    ].map((k) => (
                      <th key={k} scope="col">
                        {k}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, limit).map((row) => (
                    <tr key={row.id}>
                      <td>{row.date}</td>
                      <td>{movementLabels[row.kind]}</td>
                      <td>
                        {row.sku}
                        <small>{row.name}</small>
                      </td>
                      <td>
                        {row.quantity > 0 ? "+" : ""}
                        {qty.format(row.quantity)} {row.unit}
                      </td>
                      <td>{row.cents === null ? "—" : money(row.cents)}</td>
                      <td>
                        {row.reference || "Sin referencia"}
                        <small>{row.actor || "Sin actor registrado"}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > limit && (
            <button
              className="button secondary"
              onClick={() => setLimit((n) => n + 25)}
            >
              Ver más movimientos ({rows.length - limit})
            </button>
          )}
          <small>
            El CSV incluye todos los resultados filtrados, no solo los visibles.
            Un conteo registra cantidad y motivo, no inventa un costo de la
            diferencia.
          </small>
        </section>
      )}
    </div>
  );
}
