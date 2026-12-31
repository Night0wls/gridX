import type { PlanningToolMode, VoltageSpec } from './planning';

export type ToolOptions = {
  voltage: VoltageSpec;
  material: string;
  poleType: string;
  rating: number;
  demand: number;
  switchType: string;
  switchState: 'OPEN' | 'CLOSED';
};

type Props = {
  activeTool: PlanningToolMode;
  sourceVoltage?: VoltageSpec;
  canStepDown: boolean;
  options: ToolOptions;
  onChange: (patch: Partial<ToolOptions>) => void;
};

export function DrawingToolOptions({
  activeTool,
  sourceVoltage,
  canStepDown,
  options,
  onChange,
}: Props) {
  const {
    voltage,
    material,
    poleType,
    rating,
    demand,
    switchType,
    switchState,
  } = options;
  const extending = activeTool === 'add-pole' || activeTool === 'draw-line';
  const meters = activeTool === 'connect-home';

  return (
    <>
      {extending && (
        <>
          <select
            aria-label="Pole type"
            value={poleType}
            onChange={e => onChange({ poleType: e.target.value })}
          >
            <option value="SPUN_CONCRETE">Spun concrete</option>
            <option value="TUBULAR_STEEL">Steel</option>
            <option value="WOODEN">Wooden</option>
          </select>
          <select
            aria-label="Conductor voltage"
            value={voltage}
            onChange={e => onChange({ voltage: e.target.value as VoltageSpec })}
          >
            <option value={sourceVoltage}>{sourceVoltage}</option>
            {canStepDown && sourceVoltage !== '400V_LV' && (
              <option value="400V_LV">400 V LV</option>
            )}
          </select>
          <select
            aria-label="Conductor type"
            value={material}
            onChange={e => onChange({ material: e.target.value })}
          >
            <option value="ABC_70MM">ABC 70 mm²</option>
            <option value="ABC_50MM">ABC 50 mm²</option>
            <option value="BARE_ALL_ALUMINIUM">Bare aluminium</option>
            <option value="COPPER">Copper</option>
          </select>
        </>
      )}
      {activeTool === 'add-switch' && (
        <>
          <select
            aria-label="Switch type"
            value={switchType}
            onChange={e => onChange({ switchType: e.target.value })}
          >
            {[
              'AIR_BREAK_SWITCH',
              'DDLO_FUSE',
              'AUTO_RECLOSER',
              'LOAD_BREAK_SWITCH',
            ].map(t => (
              <option key={t} value={t}>
                {t.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
          <select
            aria-label="Switch state"
            value={switchState}
            onChange={e =>
              onChange({ switchState: e.target.value as 'OPEN' | 'CLOSED' })
            }
          >
            <option>CLOSED</option>
            <option>OPEN</option>
          </select>
        </>
      )}
      {(activeTool === 'add-transformer' || meters) && (
        <label>
          {meters ? 'Demand' : 'Rating'}{' '}
          <input
            type="number"
            min="0.01"
            step="any"
            value={(meters ? demand : rating) || ''}
            onChange={e =>
              onChange({
                [meters ? 'demand' : 'rating']: Number(e.target.value),
              })
            }
          />{' '}
          kVA
        </label>
      )}
    </>
  );
}
