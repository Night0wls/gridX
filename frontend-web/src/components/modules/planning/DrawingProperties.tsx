import { X } from 'lucide-react';
import type {
  PlannedGridItem,
  PlanningHistorySnapshot,
  PlanningWireConnection,
} from './planning';

type Props = PlanningHistorySnapshot & {
  target: PlannedGridItem | PlanningWireConnection;
  detail?: string;
  onApply: (items: PlannedGridItem[], wires: PlanningWireConnection[]) => void;
  onClose: () => void;
};

export function DrawingProperties({
  target,
  detail,
  items,
  wires,
  onApply,
  onClose,
}: Props) {
  const source = 'generatedAssetId' in target ? target : undefined;
  const wireSelected = 'fromAssetId' in target ? target : undefined;

  function apply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (source?.liveReference) return;
    const value = String(new FormData(event.currentTarget).get('value'));
    const next = items.map(item => {
      if (item.id !== target.id || item.status !== 'draft') return item;
      if (item.kind === 'pole') return { ...item, poleType: value };
      if (item.kind === 'switch')
        return { ...item, switchState: value as 'OPEN' | 'CLOSED' };
      return { ...item, capacityKva: Number(value) };
    });
    onApply(
      next,
      wires.map(wire =>
        wire.id === target.id ? { ...wire, conductorType: value } : wire
      )
    );
    onClose();
  }

  return (
    <form className="plan-properties" onSubmit={apply}>
      <header>
        {source?.generatedAssetId || 'Conductor'}
        <button type="button" aria-label="Close properties" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <p>{source ? source.label + ' · ' + source.voltageSpec : detail}</p>
      {source?.liveReference ? (
        <span>Live equipment · Read only</span>
      ) : (
        <>
          {source?.kind === 'pole' ? (
            <label>
              Material
              <select name="value" defaultValue={source.poleType}>
                <option>SPUN_CONCRETE</option>
                <option>TUBULAR_STEEL</option>
                <option>WOODEN</option>
                <option>LATTICE</option>
              </select>
            </label>
          ) : source?.kind === 'switch' ? (
            <label>
              State
              <select name="value" defaultValue={source.switchState}>
                <option>CLOSED</option>
                <option>OPEN</option>
              </select>
            </label>
          ) : wireSelected ? (
            <label>
              Conductor
              <select name="value" defaultValue={wireSelected.conductorType}>
                <option>ABC_70MM</option>
                <option>ABC_50MM</option>
                <option>BARE_ALL_ALUMINIUM</option>
                <option>COPPER</option>
              </select>
            </label>
          ) : (
            <label>
              {source?.kind === 'transformer' ? 'Rating' : 'Contract demand'}{' '}
              (kVA)
              <input
                type="number"
                name="value"
                min="0.01"
                step="any"
                defaultValue={source?.capacityKva}
                required
              />
            </label>
          )}
          <button type="submit">Apply changes</button>
        </>
      )}
    </form>
  );
}
