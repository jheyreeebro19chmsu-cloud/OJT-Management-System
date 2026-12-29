import { useState, type ReactNode } from 'react';
import { ChevronDown, FileCheck, ClipboardList, GraduationCap, Plus } from 'lucide-react';
import { requirementPhases, requirementPhase, type RequirementPhase } from '../data/requirementPhases';

export function RequirementPhaseSelect({ value, onChange, standard = false }: {
  value: RequirementPhase;
  onChange: (value: RequirementPhase) => void;
  standard?: boolean;
}) {
  return (
    <label className="block text-xs font-bold text-slate-700">
      Requirement category
      <select
        className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold focus:ring-2 focus:ring-violet-500 disabled:bg-slate-100"
        value={standard ? 'pre' : value}
        disabled={standard}
        onChange={(event) => onChange(event.target.value as RequirementPhase)}
      >
        {requirementPhases.filter(({ id }) => standard ? id === 'pre' : id !== 'pre').map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>
      {standard && <span className="mt-1 block font-normal text-slate-500">Standard templates belong to Pre-Requirements.</span>}
    </label>
  );
}

const icons = { pre: FileCheck, during: ClipboardList, post: GraduationCap };
const tones = {
  pre: 'bg-violet-50 text-violet-700',
  during: 'bg-blue-50 text-blue-700',
  post: 'bg-emerald-50 text-emerald-700',
};

export function RequirementGroups<T extends { phase?: RequirementPhase; targetRequirementKey?: string }>({
  standardCount, additional, renderAdditional, standard, filtering = false, onAdd,
}: {
  standardCount: number;
  additional: T[];
  renderAdditional: (docs: T[]) => ReactNode;
  standard: ReactNode;
  filtering?: boolean;
  onAdd?: (phase: RequirementPhase) => void;
}) {
  return (
    <div className="space-y-3">
      {requirementPhases.map(({ id, label, description }) => {
        const docs = id === 'pre' ? [] : additional.filter(doc => requirementPhase(doc) === id);
        const count = docs.length + (id === 'pre' ? standardCount : 0);
        const Icon = icons[id];
        return (
          <details key={id} open={count > 0} className="group rounded-2xl border border-slate-200 bg-white shadow-sm">
            <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl p-4 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-violet-500 [&::-webkit-details-marker]:hidden">
              <span className={`rounded-xl p-2 ${tones[id]}`}><Icon size={18} /></span>
              <span className="flex-1">
                <span className="block text-sm font-bold text-slate-900">{label}</span>
                <span className="block text-xs text-slate-500">{description}</span>
              </span>
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${tones[id]}`}>{count}</span>
              <ChevronDown size={16} className="text-slate-500 transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-4 border-t border-slate-100 p-3 sm:p-5">
              {onAdd && (
                <button
                  type="button"
                  aria-label={`Add document to ${label}`}
                  onClick={() => onAdd(id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <Plus size={15} /> Add Document
                </button>
              )}
              {id === 'pre' && standardCount > 0 && standard}
              {docs.length > 0 && renderAdditional(docs)}
              {!count && <p className="text-sm text-slate-500">{filtering ? 'No matching documents.' : 'No requirements added yet.'}</p>}
            </div>
          </details>
        );
      })}
    </div>
  );
}

export function CompliancePhases<T extends { phase?: RequirementPhase; targetRequirementKey?: string }>({
  standardCount, additional, renderAdditional, standard,
}: {
  standardCount: number;
  additional: T[];
  renderAdditional: (docs: T[]) => ReactNode;
  standard: ReactNode;
}) {
  const [active, setActive] = useState<RequirementPhase>('pre');
  const selected = active === 'pre' ? [] : additional.filter(doc => requirementPhase(doc) === active);
  return (
    <section className="space-y-3">
      <div role="group" aria-label="Document phase" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {requirementPhases.map(({ id, label }) => {
          const count = id === 'pre' ? standardCount :
            additional.filter(doc => requirementPhase(doc) === id).length;
          const Icon = icons[id];
          return (
            <button key={id} type="button" aria-pressed={active === id} onClick={() => setActive(id)}
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-3 text-left text-xs font-bold focus-visible:ring-2 focus-visible:ring-violet-500 ${
                active === id ? 'border-violet-400 bg-violet-50 text-violet-900' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}>
              <Icon size={16} className="shrink-0" />
              <span className="flex-1">{label}</span>
              <span className={`rounded-full px-2 py-0.5 ${tones[id]}`}>{count}</span>
            </button>
          );
        })}
      </div>
      {active === 'pre' && standard}
      {selected.length > 0 ? renderAdditional(selected) : active !== 'pre' && (
        <p role="status" className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-600">
          No requirements assigned for this phase.
        </p>
      )}
    </section>
  );
}
