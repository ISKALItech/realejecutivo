import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowRight,
  BusFront,
  CalendarDays,
  Check,
  ClipboardCheck,
  Eye,
  Plus,
  ShieldCheck,
} from "lucide-react";
import type { AuthUser } from "../auth";
import type { ReviewType } from "../catalogs";
import { vehicleTypeLabel, type Vehicle } from "../data";
import {
  canCloseTrip,
  addTripFuel,
  reviewTripFuel,
  closeTripCase,
  loadTripCases,
  persistTripCases,
  startTripCase,
  submitTripInspection,
  submitTripSettlement,
  tripStatus,
  type TripAnswer,
  type TripCase,
} from "../trip-reviews";
import {
  TripSettlementForm,
  TripSettlementSummary,
} from "./TripSettlementForm";
import {
  checkInGroups,
  inspectionTemplate,
} from "../../../shared/src/trip-check-in";
import { remoteEnabled, startOperations } from "../operations-client";
import { FuelCapture, FuelOverview, RouteMarginOverview, TripFuelLedger, TripMargin } from "./TripFuel";
import { verifiedFuelCycles } from "../../../shared/src/trip-fuel";
import { Modal } from "./Modal";
import { TripIncidents } from "./TripIncidents";
import { loadWorkbench } from "../requests";
import { workshop } from "../../../shared/src/workshop";

export function TripReviews({
  user,
  vehicles,
  templates,
  onlySettlements = false,
}: {
  user: AuthUser;
  vehicles: Vehicle[];
  templates: ReviewType[];
  onlySettlements?: boolean;
}) {
  const driverPortal = user.role === "DRIVER" && remoteEnabled();
  const canSeeSettlement = user.role === "DRIVER" || user.role === "ADMIN";
  const [initial] = useState(() => {
    try {
      return { cases: loadTripCases(), error: "" };
    } catch (error) {
      return {
        cases: [],
        error:
          error instanceof Error
            ? error.message
            : "No se pudieron leer los casos.",
      };
    }
  });
  const [cases, setCases] = useState(initial.cases);
  const [error, setError] = useState(initial.error);
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState<"open" | "pending" | "closed" | "all">(
    canCloseTrip(user) ? "pending" : "open",
  );
  const [dialog, setDialog] = useState<{
    kind: "start" | "pre" | "post" | "detail" | "settle" | "fuel";
    id?: string;
  } | null>(null);
  const [dialogError, setDialogError] = useState("");
  const [tripVehicles, setTripVehicles] = useState(vehicles);
  const [loadingVehicles, setLoadingVehicles] = useState(false);
  const [vehicleError, setVehicleError] = useState("");
  const [vehicleReload, setVehicleReload] = useState(0);
  const [startVehicleId, setStartVehicleId] = useState("");
  useEffect(() => {
    if (dialog?.kind !== "start") return;
    if (!remoteEnabled()) {
      setTripVehicles(vehicles);
      return;
    }
    const controller = new AbortController();
    setLoadingVehicles(true);
    setTripVehicles([]);
    setVehicleError("");
    void startOperations(controller.signal)
      .then((snapshot) => {
        if (controller.signal.aborted) return;
        setTripVehicles(snapshot.catalogs.vehicles);
        setCases(snapshot.trips);
        setStartVehicleId((id) =>
          snapshot.catalogs.vehicles.some((v) => v.id === id) ? id : "",
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setVehicleError(
            error instanceof Error
              ? error.message
              : "No se pudieron cargar las unidades.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingVehicles(false);
      });
    return () => controller.abort();
  }, [dialog?.kind, vehicleReload, vehicles]);
  const buses = tripVehicles
    .slice()
    .sort((a, b) =>
      a.fleetNumber.localeCompare(b.fleetNumber, "es", { numeric: true }),
    );
  const selected = cases.find((item) => item.id === dialog?.id);
  const cycles = user.role === "ADMIN" ? verifiedFuelCycles(cases) : [];
  const own = cases.filter(
    (item) => canCloseTrip(user) || item.driverId === user.id,
  );
  const visible = own.filter((item) =>
    onlySettlements
      ? Boolean(item.pre && item.post)
      : filter === "all" ||
        (filter === "closed"
          ? Boolean(item.closedAt)
          : filter === "pending"
            ? !item.closedAt && Boolean(item.pre && item.post)
            : !item.closedAt && !(item.pre && item.post)),
  );
  function open(kind: NonNullable<typeof dialog>["kind"], id?: string) {
    if (kind === "start") {
      setStartVehicleId("");
      setVehicleError("");
      setLoadingVehicles(remoteEnabled());
    }
    setDialog({ kind, id });
    setDialogError("");
  }
  async function commit(
    change: (latest: TripCase[]) => TripCase[],
    success: string,
    keepOpen = false,
  ): Promise<boolean> {
    try {
      const next = change(loadTripCases());
      await persistTripCases(next);
      setCases(loadTripCases());
      setError("");
      setMessage(success);
      if (!keepOpen) setDialog(null);
      setDialogError("");
      return true;
    } catch (error) {
      setDialogError(
        error instanceof Error ? error.message : "No se pudo guardar el caso.",
      );
      return false;
    }
  }
  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loadingVehicles || vehicleError || !buses.length) return;
    const fields = new FormData(event.currentTarget);
    if (
      await commit(
        (latest) =>
          startTripCase(
            latest,
            user,
            {
              busId: String(fields.get("busId") ?? ""),
              departureDate: String(fields.get("departureDate") ?? ""),
              returnDate: String(fields.get("returnDate") ?? ""),
              ...(driverPortal
                ? {
                    detail: {
                      destination: String(fields.get("destination") ?? ""),
                      folio: String(fields.get("folio") ?? ""),
                    },
                  }
                : {}),
            },
            tripVehicles,
          ),
        driverPortal
          ? "Viaje iniciado. Continúa con Pre trip."
          : "Caso iniciado. Completa pre y post trip para enviarlo a revisión.",
      )
    )
      setFilter("open");
  }
  return (
    <>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="notice success" role="status">
          <Check size={17} />
          {message}
        </div>
      )}
      {user.role === "ADMIN" && remoteEnabled() && <FuelOverview cases={cases} cycles={cycles} onOpen={(id) => open("detail", id)} />}
      {user.role === "ADMIN" && remoteEnabled() && <RouteMarginOverview cases={cases} cycles={cycles} onOpen={(id) => open("detail", id)} />}
      <section className="card trip-case-list">
        <div className="section-heading">
          <div>
            <h2>
              {onlySettlements
                ? "Mis liquidaciones"
                : driverPortal
                  ? "Mis viajes"
                  : "Casos de revisión de viaje"}{" "}
              <span className="count-pill">{own.length}</span>
            </h2>
            <p>
              {onlySettlements
                ? "Envíos y pendientes por viaje."
                : driverPortal
                  ? "Iniciar viaje → Pre trip → Post trip → Liquidación."
                  : "Pre trip + post trip → revisión del mecánico o admin → Cierre de caso."}
            </p>
          </div>
          {user.role === "DRIVER" && !onlySettlements && (
            <button className="button primary" onClick={() => open("start")}>
              <Plus size={16} />
              {driverPortal ? "Iniciar viaje" : "Iniciar caso de revisión"}
            </button>
          )}
        </div>
        {!onlySettlements && (
          <div
            className="request-filters"
            role="group"
            aria-label="Filtrar casos de revisión"
          >
            {(
              [
                ["open", "En captura"],
                ["pending", "Pendientes de revisión"],
                ["closed", "Cierre de caso"],
                ["all", "Todos"],
              ] as const
            ).map(([value, label]) => (
              <button
                type="button"
                key={value}
                aria-pressed={filter === value}
                className={filter === value ? "selected" : ""}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {!visible.length ? (
          <div className="empty-state">
            <span className="empty-state-icon" aria-hidden="true">
              <ClipboardCheck size={32} />
            </span>
            <h3>
              {onlySettlements
                ? "Sin viajes con Post trip registrado"
                : "Sin casos en este estado"}
            </h3>
            <p>
              {canCloseTrip(user)
                ? "Los casos llegan a pendientes cuando el chofer termina ambas revisiones."
                : "Inicia un caso con la unidad y las fechas de tu viaje."}
            </p>
          </div>
        ) : (
          <div className="request-list">
            {visible.map((item) => (
              <article className="request-item" key={item.id}>
                <div className="request-item-top">
                  <span
                    className={`badge ${item.closedAt ? "green" : item.pre && item.post ? "amber" : "neutral"}`}
                  >
                    {tripStatus(item)}
                  </span>
                  <small>{item.number}</small>
                </div>
                <h3>
                  <BusFront size={16} /> {item.fleetNumber} ·{" "}
                  {item.detail?.destination || item.driverName}
                </h3>
                <div className="request-meta">
                  <span>
                    <CalendarDays size={13} />
                    Ida: {item.departureDate}
                  </span>
                  <span>Regreso: {item.returnDate}</span>
                  {item.detail?.folio && (
                    <span>Servicio: {item.detail.folio}</span>
                  )}
                </div>
                <div className="trip-stage-summary">
                  <span className={item.pre ? "complete" : ""}>
                    Pre trip {item.pre ? "· Realizada" : "· Pendiente"}
                  </span>
                  <span className={item.post ? "complete" : ""}>
                    Post trip {item.post ? "· Realizada" : "· Pendiente"}
                  </span>
                </div>
                {canSeeSettlement && item.post && (
                  <p className="modal-description">
                    {item.settlement
                      ? "Liquidación enviada"
                      : "Liquidación pendiente"}
                  </p>
                )}
                <div className="request-item-bottom">
                  <button
                    className="text-button"
                    onClick={() => open("detail", item.id)}
                  >
                    <Eye size={15} />
                    Ver caso
                  </button>
                  {driverPortal &&
                    item.driverId === user.id &&
                    item.pre &&
                    item.post &&
                    !item.settlement && (
                      <button
                        type="button"
                        className="button primary"
                        onClick={() => open("settle", item.id)}
                      >
                        Capturar liquidación
                      </button>
                    )}
                  {driverPortal && item.driverId === user.id && item.pre?.odometer !== undefined && !item.post && !item.closedAt && (
                    <button type="button" className="button secondary" onClick={() => open("fuel", item.id)}>Registrar carga</button>
                  )}
                  {!item.closedAt &&
                    user.role === "DRIVER" &&
                    item.driverId === user.id &&
                    !item.post && (
                      <button
                        className="button primary"
                        onClick={() => open(item.pre ? "post" : "pre", item.id)}
                      >
                        Realizar {item.pre ? "post" : "pre"} trip{" "}
                        <ArrowRight size={15} />
                      </button>
                    )}
                  {!item.closedAt &&
                    item.pre &&
                    item.post &&
                    canCloseTrip(user) && (
                      <button
                        className="button primary"
                        onClick={() => open("detail", item.id)}
                      >
                        {item.checkInV1
                          ? "Revisar Post trip"
                          : "Revisar y cerrar"}{" "}
                        <ArrowRight size={15} />
                      </button>
                    )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <div className="safety-note">
        <ShieldCheck size={19} />
        <div>
          <strong>El único resultado de cierre es «Cierre de caso».</strong>
          <p>
            No hay cierre negativo. Las fallas registradas se conservan; cerrar
            el caso no resuelve incidencias ni autoriza circulación. Los casos
            se guardan en PostgreSQL y se comparten entre los usuarios
            autorizados.
          </p>
        </div>
      </div>
      {dialog?.kind === "start" && (
        <Modal
          title={driverPortal ? "Iniciar viaje" : "Iniciar caso de revisión"}
          onClose={() => setDialog(null)}
        >
          <form onSubmit={start}>
            <p className="modal-description">
              El mismo chofer completa pre y post trip. Solo un caso abierto por
              unidad, sea Autobús o Sprinter.
            </p>
            {dialogError && (
              <div className="notice error" role="alert">
                {dialogError}
              </div>
            )}
            {loadingVehicles && (
              <p role="status">Cargando unidades desde el servidor…</p>
            )}
            {vehicleError && (
              <div className="notice error" role="alert">
                <p>{vehicleError}</p>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setVehicleReload((n) => n + 1)}
                >
                  Reintentar carga de unidades
                </button>
              </div>
            )}
            {!loadingVehicles && !vehicleError && !buses.length && (
              <p role="status">
                No hay unidades registradas para iniciar un viaje. Admin debe
                revisar el catálogo y el tipo de unidad.
              </p>
            )}
            <p className="section-footnote">
              Este flujo admite Autobús y Sprinter de pasajeros.
            </p>
            <div className="field-grid">
              <label className="field full">
                Unidad del viaje *
                <select
                  name="busId"
                  required
                  value={startVehicleId}
                  onChange={(event) => setStartVehicleId(event.target.value)}
                  disabled={
                    loadingVehicles || Boolean(vehicleError) || !buses.length
                  }
                >
                  <option value="">Selecciona la unidad</option>
                  {buses.map((vehicle) => (
                    <option value={vehicle.id} key={vehicle.id}>
                      {[
                        vehicle.fleetNumber,
                        vehicleTypeLabel(vehicle.type),
                        vehicle.brand,
                        vehicle.model,
                        vehicle.plate,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Fecha de ida *
                <input type="date" name="departureDate" required />
              </label>
              <label className="field">
                Fecha de regreso *
                <input type="date" name="returnDate" required />
              </label>
            </div>
            {driverPortal && (
              <div className="field-grid">
                <label className="field">
                  Destino *<input name="destination" maxLength={120} required />
                </label>
                <label className="field">
                  Folio de servicio / contrato
                  <input name="folio" maxLength={80} />
                </label>
              </div>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="button secondary"
                onClick={() => setDialog(null)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={
                  loadingVehicles || Boolean(vehicleError) || !buses.length
                }
              >
                {driverPortal ? "Iniciar viaje" : "Iniciar caso"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {selected && (dialog?.kind === "pre" || dialog?.kind === "post") && (
        <Modal
          title={`Revisión ${dialog.kind} trip · ${selected.fleetNumber}`}
          onClose={() => setDialog(null)}
        >
          <TripInspectionForm
            item={selected}
            stage={dialog.kind}
            templates={templates}
            error={dialogError}
            onSubmit={async (
              answers,
              notes,
              template,
              articleCounts,
              faultActions,
              odometer,
            ) => {
              const saved = await commit(
                (latest) =>
                  submitTripInspection(
                    latest,
                    user,
                    selected.id,
                    dialog.kind as "pre" | "post",
                    answers,
                    notes,
                    template,
                    articleCounts,
                    faultActions,
                    odometer,
                  ),
                dialog.kind === "post"
                  ? driverPortal
                    ? "Post trip registrado. Taller o Administración debe aprobarlo; puedes capturar la liquidación."
                    : "Ambas revisiones están completas. Caso pendiente de revisión por mecánico o admin."
                  : "Pre trip enviada. El caso sigue en captura hasta realizar post trip.",
              );
              if (saved && dialog.kind === "post") setFilter("pending");
              if (
                saved &&
                selected.checkInV1 &&
                Object.values(faultActions ?? {}).includes("damage")
              )
                open("detail", selected.id);
            }}
          />
        </Modal>
      )}
      {selected && dialog?.kind === "settle" && driverPortal && (
        <Modal
          title={`Liquidación · ${selected.number}`}
          onClose={() => setDialog(null)}
        >
          <TripSettlementForm
            item={selected}
            error={dialogError}
            onSubmit={(input) =>
              commit(
                (latest) =>
                  submitTripSettlement(latest, user, selected.id, input),
                "Liquidación enviada. Pendiente de validación administrativa.",
              )
            }
          />
        </Modal>
      )}
      {selected && dialog?.kind === "fuel" && driverPortal && (
        <Modal title="Registrar carga" onClose={() => setDialog(null)}>
          {dialogError && <div className="notice error" role="alert">{dialogError}</div>}
          <FuelCapture trip={selected} onSave={(input) =>
            commit((latest) => addTripFuel(latest, user, selected.id, crypto.randomUUID(), input),
              "Carga guardada. Se incluirá en la liquidación.")
          } />
        </Modal>
      )}
      {selected && dialog?.kind === "detail" && (
        <Modal
          title={`Caso ${selected.number}`}
          onClose={() => setDialog(null)}
        >
          <p className="modal-description">
            {selected.fleetNumber} · {selected.driverName}
            <br />
            Ida {selected.departureDate} · Regreso {selected.returnDate}
            {selected.detail && (
              <>
                <br />
                Destino: {selected.detail.destination}
                {selected.detail.folio &&
                  ` · Servicio: ${selected.detail.folio}`}
              </>
            )}
          </p>
          <span className="badge neutral">{tripStatus(selected)}</span>
          {remoteEnabled() && (
            <TripIncidents
              tripId={selected.id}
              photos
              canAddPhotos={canCloseTrip(user) || !selected.closedAt}
            />
          )}
          {selected.template && (
            <p className="modal-description">
              Formato: {selected.template.name} · Versión{" "}
              {selected.template.version}
            </p>
          )}
          {(["pre", "post"] as const).map((stage) => (
            <section className="trip-inspection-detail" key={stage}>
              <h3>{stage === "pre" ? "Pre trip" : "Post trip"}</h3>
              {selected[stage] ? (
                <>
                  {selected[stage].odometer !== undefined && (
                    <p>Odómetro: {selected[stage].odometer} km</p>
                  )}
                  <small>
                    {new Date(selected[stage].submittedAt).toLocaleString(
                      "es-MX",
                    )}
                  </small>
                  {selected.template?.aspects.map((aspect) => (
                    <div className="trip-result" key={aspect.id}>
                      <span>{aspect.text}</span>
                      <span
                        className={`badge ${selected[stage]!.answers[aspect.id] === "good" ? "green" : "red"}`}
                      >
                        {selected[stage]!.answers[aspect.id] === "good"
                          ? "Bien"
                          : "Con falla"}
                      </span>
                    </div>
                  ))}
                  <p className="request-description">
                    {selected[stage].notes || "Sin observaciones adicionales."}
                  </p>
                  {selected[stage].articles?.map((article) => (
                    <p key={article.articleId}>
                      {article.name} · {article.category}: {article.quantity}{" "}
                      existentes (antes: {article.before})
                    </p>
                  ))}
                </>
              ) : (
                <p className="modal-description">Pendiente de realizar.</p>
              )}
            </section>
          ))}
          {dialogError && (
            <div className="notice error" role="alert">
              {dialogError}
            </div>
          )}
          {canSeeSettlement && <TripSettlementSummary item={selected} />}
          {user.role === "ADMIN" && <TripMargin trip={selected} cycles={cycles} />}
          {canSeeSettlement && <TripFuelLedger trip={selected} onReview={user.role === "ADMIN"
            ? (loadId, status, note, receipt) => commit((latest) => reviewTripFuel(latest, user, selected.id, loadId, status, note, receipt), "Conciliación guardada.", true)
            : undefined} />}
          {selected.closedAt ? (
            <div className="modal-note">
              <Check size={17} />
              <div>
                <strong>
                  {selected.checkInV1 ? "Post trip aprobado" : "Cierre de caso"}
                </strong>
                <p>
                  Tipo de revisión: {selected.template?.name ?? "Pre/Post trip"}
                </p>
                <p>
                  {selected.closedBy?.name} ·{" "}
                  {new Date(selected.closedAt).toLocaleString("es-MX")}
                </p>
                <p>{selected.closingNotes}</p>
              </div>
            </div>
          ) : selected.pre && selected.post && canCloseTrip(user) ? (
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                if (
                  await commit(
                    (latest) =>
                      closeTripCase(
                        latest,
                        user,
                        selected.id,
                        String(fields.get("closingNotes") ?? ""),
                      ),
                    selected.checkInV1
                      ? "Post trip aprobado. No cambia la autorización de circulación."
                      : "Cierre de caso registrado. Se conserva todo el historial pre y post trip.",
                  )
                )
                  setFilter("closed");
              }}
            >
              <label className="field">
                {selected.checkInV1
                  ? "Observaciones de aprobación (opcional)"
                  : "Observaciones de cierre (opcional)"}
                <textarea name="closingNotes" maxLength={2000} rows={3} />
              </label>
              <div className="modal-actions">
                <button type="submit" className="button primary">
                  <Check size={16} />
                  {selected.checkInV1 ? "Aprobar Post trip" : "Cierre de caso"}
                </button>
              </div>
            </form>
          ) : (
            <p className="modal-note">
              {selected.pre && selected.post
                ? "Pendiente de revisión y cierre por mecánico o admin."
                : "Faltan revisiones. El caso todavía no puede cerrarse."}
            </p>
          )}
        </Modal>
      )}
    </>
  );
}

function TripInspectionForm({
  item,
  stage,
  templates,
  error,
  onSubmit,
}: {
  item: TripCase;
  stage: "pre" | "post";
  templates: ReviewType[];
  error: string;
  onSubmit: (
    answers: Record<string, TripAnswer>,
    notes: string,
    template?: ReviewType,
    articleCounts?: Record<string, number>,
    faultActions?: Record<string, "report" | "request" | "damage">,
    odometer?: number,
  ) => void;
}) {
  const available = templates.filter(
    (template) => template.frequency === "trip" && template.aspects.length > 0,
  );
  const [templateId, setTemplateId] = useState(
    available.find((template) => template.id === "trip")?.id ??
      available[0]?.id ??
      "",
  );
  const [answers, setAnswers] = useState<Record<string, TripAnswer>>({});
  const [notes, setNotes] = useState("");
  const [articles] = useState(() =>
    workshop(loadWorkbench()).articles.filter(
      (v) => v.busId === item.busId && v.active,
    ),
  );
  const [counts, setCounts] = useState<Record<string, number>>(() =>
    Object.fromEntries(articles.map((v) => [v.id, v.quantity])),
  );
  const [actions, setActions] = useState<
    Record<string, "report" | "request" | "damage">
  >({});
  const template = inspectionTemplate(
    item,
    available.find((value) => value.id === templateId),
  );
  const groups = template
    ? item.checkInV1
      ? checkInGroups(template)
      : [{ title: "", aspects: template.aspects }]
    : [];
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const km = new FormData(event.currentTarget).get("odometer");
        onSubmit(
          answers,
          notes,
          template,
          counts,
          Object.fromEntries(
            Object.entries(actions).filter(([id]) => answers[id] === "fault"),
          ),
          typeof km === "string" && km.trim() ? Number(km) : undefined,
        );
      }}
    >
      <p className="modal-description">
        Marca una sola opción por aspecto. Después de enviar no se modifica esta
        captura. Si notas un golpe nuevo, márcalo como Golpe. Una vez guardado
        el reporte, abre Estado de la unidad para agregar sus fotos.
      </p>
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {!item.template && available.length > 0 && (
        <label className="field">
          Formato de revisión de viaje
          <select
            value={templateId}
            onChange={(event) => {
              setTemplateId(event.target.value);
              setAnswers({});
            }}
          >
            {available.map((value) => (
              <option key={value.id} value={value.id}>
                {value.name} · v{value.version}
              </option>
            ))}
          </select>
        </label>
      )}
      {item.detail && (
        <label className="field">
          Odómetro {stage === "pre" ? "inicial" : "final"} (km) *
          <input
            type="number"
            name="odometer"
            required
            step="1"
            max="1000000000"
            min={stage === "post" ? (item.pre?.odometer ?? 0) : 0}
          />
        </label>
      )}
      <TripIncidents
        tripId={item.id}
        photos={remoteEnabled()}
        canAddPhotos={!item.closedAt}
      />
      {!template ? (
        <div className="notice error" role="alert">
          El mecánico o administrador debe definir primero los aspectos en
          «Tipos de revisión», con periodicidad «Cada viaje». No se inventan
          puntos de verificación.
        </div>
      ) : (
        <>
          <p className="modal-description">
            {template.name} · Versión {template.version}. El formato se conserva
            igual para pre y post trip.
          </p>
          <div className="review-answer-list">
            {groups.map((group) => (
              <section key={group.title || "legacy"}>
                {group.title && <h3>{group.title}</h3>}
                {group.aspects.map((aspect) => (
                  <fieldset className="review-answer" key={aspect.id}>
                    <legend>{aspect.text}</legend>
                    <div>
                      {(
                        [
                          ["good", "Bien"],
                          ["fault", "Con falla"],
                        ] as const
                      ).map(([value, label]) => (
                        <label
                          key={value}
                          className={answers[aspect.id] === value ? value : ""}
                        >
                          <input
                            type="radio"
                            name={`trip-answer-${aspect.id}`}
                            checked={answers[aspect.id] === value}
                            onChange={() =>
                              setAnswers({ ...answers, [aspect.id]: value })
                            }
                          />
                          <span className="answer-box">
                            {answers[aspect.id] === value && (
                              <Check size={13} />
                            )}
                          </span>
                          {label}
                        </label>
                      ))}
                    </div>
                    {answers[aspect.id] === "fault" && (
                      <label className="field">
                        Acción para este aspecto
                        <select
                          value={actions[aspect.id] ?? "report"}
                          onChange={(e) =>
                            setActions({
                              ...actions,
                              [aspect.id]: e.target.value as
                                "report" | "request" | "damage",
                            })
                          }
                        >
                          <option value="report">
                            Reportar falla en estado de la unidad
                          </option>
                          <option value="damage">
                            Reportar golpe / incidencia (daño físico)
                          </option>
                          <option value="request">
                            Crear solicitud de servicio vinculada
                          </option>
                        </select>
                      </label>
                    )}
                    {stage === "post" && (
                      <small>
                        Pre trip:{" "}
                        {item.pre?.answers[aspect.id] === "good"
                          ? "Bien"
                          : "Con falla"}
                      </small>
                    )}
                  </fieldset>
                ))}
              </section>
            ))}
          </div>
          <label className="field trip-inspection-notes">
            Observaciones de la revisión
            <small>Obligatorias con falla o cambio de artículos.</small>
            <textarea
              maxLength={2000}
              aria-label="Observaciones de la revisión"
              required={
                Object.values(answers).includes("fault") ||
                articles.some((a) => counts[a.id] !== a.quantity)
              }
              value={notes}
              rows={3}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          {articles.length > 0 && (
            <section>
              <h3>Artículos de la unidad</h3>
              <p>
                Registra la cantidad existente. Faltantes y recuperaciones
                quedan vinculados al chofer y al viaje, sin cobros automáticos.
              </p>
              {articles.map((a) => (
                <label className="field" key={a.id}>
                  {a.name} · {a.category} · Registrado: {a.quantity}
                  <input
                    aria-label={`Cantidad existente de ${a.name}`}
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={Number.isFinite(counts[a.id]) ? counts[a.id] : ""}
                    onChange={(e) =>
                      setCounts({
                        ...counts,
                        [a.id]:
                          e.target.value === "" ? NaN : Number(e.target.value),
                      })
                    }
                  />
                </label>
              ))}
            </section>
          )}
          <div className="modal-actions">
            <button type="submit" className="button primary">
              Enviar revisión {stage} trip <ArrowRight size={15} />
            </button>
          </div>
        </>
      )}
    </form>
  );
}
