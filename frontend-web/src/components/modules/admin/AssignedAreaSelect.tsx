import type { UserRole } from '../../../types';
import type { useOperationalAreas } from './operationalAreas';

interface Props {
  options: ReturnType<typeof useOperationalAreas>;
  role: UserRole;
  value: string;
  onChange: (name: string) => void;
  className: string;
  disabled?: boolean;
}

export function AssignedAreaSelect({
  options,
  role,
  value,
  onChange,
  className,
  disabled,
}: Props) {
  const { areas, loading, failed, retry } = options;
  const required = role === 'AREA_ENGINEER';
  const missing = value && !areas.some(area => area.name === value);
  return (
    <div>
      <label>
        Assigned area {required ? '(required)' : '(optional)'}
        <select
          name="area"
          className={className}
          required={required}
          value={value}
          disabled={disabled || loading || failed}
          onChange={event => onChange(event.target.value)}
        >
          <option value="">No area</option>
          {missing && (
            <option disabled value={value}>
              {value} (unavailable)
            </option>
          )}
          {areas.map(area => (
            <option key={area.id} value={area.name}>
              {area.name} ({area.code})
            </option>
          ))}
        </select>
      </label>
      {loading && <p role="status">Loading operational areas…</p>}
      {failed && (
        <p role="alert">
          Unable to load operational areas.{' '}
          <button type="button" className="underline" onClick={retry}>
            Retry
          </button>
        </p>
      )}
      {!failed && !loading && !areas.length && (
        <p role="status">No areas declared yet.</p>
      )}
      {!failed && !loading && missing && (
        <p role="alert">
          This assignment is no longer listed. Select a registered area to
          replace it.
        </p>
      )}
    </div>
  );
}
