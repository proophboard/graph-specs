import { useState, type FormEvent, type MutableRefObject } from "react";
import { Plus, X } from "lucide-react";
import { api, errorMessage } from "./api";
import { useData } from "./data";
import { navigate } from "./route";
import { useToast } from "./toast";
import { TypeSelect } from "./TypeSelect";
import { Dialog } from "./ui";

interface Props {
  onClose: () => void;
  initialName?: string;
  initialType?: string;
  /** Called instead of navigating to the new artifact (e.g. to link it from the editor). */
  onCreated?: (artifact: { name: string; slug: string }) => void;
  /** Ref used to suppress the "redirect to first artifact" fallback while the new slug arrives in the index. */
  incomingSlug?: MutableRefObject<string | null>;
}

export function NewArtifactDialog({ onClose, initialName = "", initialType, onCreated, incomingSlug }: Props) {
  const { refresh, types } = useData();
  const toast = useToast();
  const [name, setName] = useState(initialName);
  const [type, setType] = useState(initialType ?? types[0]?.name ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api.addArtifact({ name, type });
      await refresh();
      toast.success(`Created ${created.name}`);
      if (onCreated) onCreated(created);
      else {
        if (incomingSlug) incomingSlug.current = created.slug;
        navigate({ view: "artifacts", id: created.slug });
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Dialog title="New artifact" onClose={onClose}>
      <form onSubmit={submit} style={{ padding: 0 }}>
        <div className="field">
          <label htmlFor="new-artifact-type">Type</label>
          <TypeSelect id="new-artifact-type" value={type} onChange={setType} />
        </div>
        <div className="field">
          <label htmlFor="new-artifact-name">Name</label>
          <input id="new-artifact-name" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {error && <p className="error-text">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            <X size={18} aria-hidden /> Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy || name.trim() === "" || type === ""}>
            <Plus size={18} aria-hidden /> Create
          </button>
        </div>
      </form>
    </Dialog>
  );
}
