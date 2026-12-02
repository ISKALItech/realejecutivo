import { useEffect, useRef, useState } from "react";

type Photo = {
  id: string;
  title: string;
  sourceId: string;
  stage: string | null;
  driverName?: string | null;
  uploadedBy?: string;
  uploadedAt: string;
};

async function jpeg(file: File) {
  if (file.size > 20 * 1024 * 1024)
    throw new Error("Selecciona una imagen de hasta 20 MB.");
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error("No pude abrir esa foto. Prueba con JPEG o PNG.");
    }
    const scale = Math.min(
      1,
      1400 / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No se pudo preparar la foto.");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const base64 = canvas.toDataURL("image/jpeg", 0.77).split(",")[1];
    if (!base64 || base64.length > 1_398_104)
      throw new Error("La foto preparada supera el tamaño permitido.");
    return base64;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function DamagePhotos({
  tripId,
  unitId,
  sourceId,
  writable = false,
}: {
  tripId?: string;
  unitId?: string;
  sourceId?: string;
  writable?: boolean;
}) {
  const [rows, setRows] = useState<Photo[] | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [page, setPage] = useState<string | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const file = useRef<HTMLInputElement>(null);
  const query = new URLSearchParams(
    tripId ? { tripId } : { unitId: unitId ?? "" },
  ).toString();
  const api = "/api/operations/damage-photos";
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams(query);
    if (sourceId) params.set("sourceId", sourceId);
    if (page) params.set("cursor", page);
    if (!tripId && filter.trim()) params.set("driver", filter.trim());
    void fetch(`${api}?${params}`, {
      credentials: "include",
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw new Error("No se pudieron cargar las fotos.");
        const body = (await r.json()) as {
          photos?: Photo[];
          nextCursor?: string | null;
        };
        if (!Array.isArray(body.photos))
          throw new Error("No se pudieron cargar las fotos.");
        if (!controller.signal.aborted) {
          const photos = body.photos;
          setRows((current) =>
            page ? [...(current ?? []), ...photos] : photos,
          );
          setNext(body.nextCursor ?? null);
        }
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted)
          setError(
            e instanceof Error ? e.message : "No se pudieron cargar las fotos.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [query, reload, sourceId, page, tripId, filter]);
  const visible = rows;
  async function upload() {
    const selected = file.current?.files?.[0];
    if (!selected || !sourceId || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const base64 = await jpeg(selected);
      const result = await fetch(api, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tripId, unitId, sourceId, base64 }),
      });
      if (!result.ok) {
        const body = (await result.json().catch(() => ({}))) as {
          message?: string;
        };
        throw new Error(body.message || "No se pudo guardar la foto.");
      }
      if (file.current) file.current.value = "";
      setNotice("Foto agregada al historial.");
      setPage(null);
      setReload((v) => v + 1);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la foto.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section
      className="trip-inspection-detail"
      aria-label="Evidencia fotográfica"
    >
      <h4>
        {sourceId
          ? "Fotos de este golpe"
          : "Historial fotográfico de la unidad"}
      </h4>
      {!sourceId && !tripId && (
        <label className="field">
          Filtrar por chofer
          <input
            type="search"
            maxLength={120}
            value={filter}
            onChange={(e) => {
              setPage(null);
              setNext(null);
              setRows(null);
              setFilter(e.target.value);
            }}
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!rows && !error && <p role="status">Cargando fotos…</p>}
      {visible?.length === 0 && (
        <p>No hay fotos registradas para esta consulta.</p>
      )}
      {visible?.map((row) => {
        const src = `${api}/${encodeURIComponent(row.id)}?${query}`;
        return (
          <figure key={row.id} className="order-service-detail">
            <a href={src} target="_blank" rel="noreferrer">
              <img
                src={src}
                alt={row.title}
                loading="lazy"
                width={180}
                style={{ maxWidth: "100%", height: "auto" }}
              />
            </a>
            <figcaption>
              {row.title} ·{" "}
              {new Date(row.uploadedAt).toLocaleDateString("es-MX")}
              {row.stage && ` · ${row.stage}`}
              {row.driverName && ` · Chofer del viaje: ${row.driverName}`}
              {row.uploadedBy && ` · Foto registrada por: ${row.uploadedBy}`}
            </figcaption>
          </figure>
        );
      })}
      {next && (
        <button
          type="button"
          className="button secondary"
          disabled={loading}
          onClick={() => setPage(next)}
        >
          Cargar fotos anteriores
        </button>
      )}
      {writable && sourceId && (
        <div className="field">
          <label>
            Tomar o elegir foto
            <input type="file" accept="image/*" ref={file} disabled={saving} />
          </label>
          <button
            type="button"
            className="button secondary"
            disabled={saving}
            onClick={() => void upload()}
          >
            {saving ? "Guardando…" : "Guardar foto del golpe"}
          </button>
        </div>
      )}
    </section>
  );
}
