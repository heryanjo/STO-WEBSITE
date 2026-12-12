"use client";

import { useEffect, useRef, useState } from "react";
import { CloseIcon } from "./icons";
import "./prompt-templates.css";

type Template = { id: string; title: string; prompt: string; revision: number };
type Draft = { title: string; prompt: string; original?: Template };

async function requestTemplates(path = "", method = "GET", body?: object) {
  const response = await fetch("/api/templates" + path, {
    method, cache: "no-store",
    ...(body && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (response.status === 401) throw new Error("Your session ended. Sign in again to access your templates.");
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not access templates.");
  return result;
}

export function PromptTemplates({ prompt, onUse, onClose }: {
  prompt: string; onUse: (text: string) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Template[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [remove, setRemove] = useState<Template | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    requestTemplates().then(result => { if (active) setItems(result.templates); })
      .catch(reason => { if (active) setError(reason.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  async function save() {
    if (!draft || busy) return;
    const { title, prompt, original } = draft;
    setBusy(true);
    setError("");
    try {
      const result = await requestTemplates(original ? "/" + original.id : "", original ? "PUT" : "POST", {
        title, prompt, revision: original?.revision,
      });
      setItems(previous => [result.template, ...previous.filter(item => item.id !== result.template.id)]);
      setDraft(null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save template."); }
    finally { setBusy(false); }
  }

  async function destroy() {
    if (!remove || busy) return;
    setBusy(true);
    setError("");
    try {
      await requestTemplates("/" + remove.id, "DELETE", {revision: remove.revision});
      setItems(previous => previous.filter(item => item.id !== remove.id));
      setRemove(null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not delete template."); }
    finally { setBusy(false); }
  }

  return (
    <dialog ref={dialog} aria-labelledby="template-heading" onClose={onClose}>
      <div className="ohf-dialog-panel bo-templates">
        <header className="ohf-keys-head">
          <h2 id="template-heading">{draft ? (draft.original ? "Edit template" : "New template") : "Prompt templates"}</h2>
          <button type="button" className="ohf-icon-btn" aria-label="Close templates" onClick={onClose}><CloseIcon size={16}/></button>
        </header>
        {error && <p role="alert" className="template-error">{error}</p>}
        {draft ? (
          <form onSubmit={event => { event.preventDefault(); void save(); }}>
            <label>Name<input className="ohf-input" autoFocus value={draft.title} required maxLength={120}
              onChange={event => setDraft({...draft, title:event.target.value})} /></label>
            <label>Prompt<textarea className="ohf-input" rows={6} value={draft.prompt} required maxLength={16000}
              onChange={event => setDraft({...draft, prompt:event.target.value})} /></label>
            <div className="template-actions"><button type="button" className="ohf-btn-quiet" disabled={busy} onClick={() => {setDraft(null); setError("");}}>Cancel</button>
            <button className="ohf-keys-save" disabled={busy || !draft.title.trim() || !draft.prompt.trim()}>Save template</button></div>
          </form>
        ) : remove ? (
          <div><p>Delete “{remove.title}”?</p><div className="template-actions">
            <button type="button" className="ohf-btn-quiet" disabled={busy} onClick={() => setRemove(null)}>Cancel</button>
            <button type="button" className="ohf-keys-save" disabled={busy} onClick={() => void destroy()}>Delete template</button>
          </div></div>
        ) : (
          <>
            <div className="template-toolbar"><p>Your saved prompts</p>
              <button type="button" className="ohf-keys-save" disabled={busy} onClick={() => {setDraft({title:"", prompt}); setError("");}}>New template</button>
            </div>
            {busy ? <p role="status">Loading templates…</p> : !items.length && !error && <p>Save your first prompt to use it again in the composer.</p>}
            <ul className="template-list">{items.map(item => (
              <li key={item.id}><h3>{item.title}</h3><p>{item.prompt}</p>
                <div className="template-actions">
                  <button className="ohf-ctl" type="button" onClick={() => onUse(item.prompt)}>Use prompt</button>
                  <button className="ohf-btn-quiet" type="button" onClick={() => {setError(""); setDraft({...item, original:item});}}>Edit</button>
                  <button className="ohf-btn-quiet" type="button" onClick={() => {setError(""); setRemove(item);}}>Delete</button>
                </div>
              </li>
            ))}</ul>
            <footer><a target="_top" href="/signout-with-chatgpt?return_to=%2F">Sign out</a></footer>
          </>
        )}
      </div>
    </dialog>
  );
}
