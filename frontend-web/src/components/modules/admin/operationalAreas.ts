import { useEffect, useState } from 'react';
import type { UserRole } from '../../../types';
import { sessionRequest } from '../../auth/sessionValidation';
import { readStoredAccessToken } from '../../../services/http';

export const ADMIN_REQUEST_MS = 10_000;
export const AREA_NAME_LIMIT = 100;
const AREA_PATH = '/auth/areas';

export const AREA_LIMITS = {
  codeMin: 3,
  codeMax: 30,
  nameMin: 3,
  provinceMin: 2,
  provinceMax: 100,
  descriptionMax: 500,
} as const;

interface OperationalArea {
  id: string;
  name: string;
  code: string;
}

function isArea(value: unknown): value is OperationalArea {
  if (!value || typeof value !== 'object') return false;
  const area = value as Partial<OperationalArea>;
  return (
    [area.id, area.name, area.code].every(
      field => typeof field === 'string' && field.trim()
    ) && Array.from(area.name ?? '').length <= AREA_NAME_LIMIT
  );
}

export async function loadAreas(token: string, signal: AbortSignal) {
  const result = await sessionRequest<unknown>(token, AREA_PATH, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(ADMIN_REQUEST_MS)]),
  });
  if (
    !Array.isArray(result) ||
    !result.every(isArea) ||
    new Set(result.map(area => area.id)).size !== result.length ||
    new Set(result.map(area => area.name)).size !== result.length
  )
    throw new Error('Invalid operational area list.');
  return result;
}

export async function declareArea(
  token: string,
  input: {
    code: string;
    name: string;
    province?: string;
    description: string | null;
  },
  signal: AbortSignal
) {
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  const province = input.province?.trim();
  const { codeMin, codeMax, nameMin, provinceMin, provinceMax } = AREA_LIMITS;
  if (
    code.length < codeMin ||
    code.length > codeMax ||
    !/^[A-Z0-9-]+$/.test(code)
  )
    throw new Error(
      `Use ${codeMin}–${codeMax} letters, numbers or hyphens for the area code.`
    );
  const nameLength = Array.from(name).length;
  if (nameLength < nameMin || nameLength > AREA_NAME_LIMIT)
    throw new Error(
      `Enter an area name of ${nameMin}–${AREA_NAME_LIMIT} characters.`
    );
  const provinceLength = Array.from(province ?? '').length;
  if (
    province &&
    (provinceLength < provinceMin || provinceLength > provinceMax)
  )
    throw new Error(
      `Enter a province of ${provinceMin}–${provinceMax} characters or leave it blank.`
    );

  // The backend applies its default only when the province field is omitted.
  const result = await sessionRequest<unknown>(token, AREA_PATH, {
    method: 'POST',
    body: {
      code,
      name,
      description: input.description,
      ...(province ? { province } : {}),
    },
    signal: AbortSignal.any([signal, AbortSignal.timeout(ADMIN_REQUEST_MS)]),
  });
  if (!isArea(result))
    throw new Error(
      'Unexpected area response. Check the area list before retrying.'
    );
  return result;
}

export function validAssignment(
  role: UserRole,
  name: string,
  areas: OperationalArea[]
) {
  return name === ''
    ? role !== 'AREA_ENGINEER'
    : areas.some(area => area.name === name);
}

export function useOperationalAreas(token: string) {
  const [generation, setGeneration] = useState(0);
  const [result, setResult] = useState<{
    token: string;
    generation: number;
    areas: OperationalArea[];
    failed: boolean;
  }>();
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const { signal } = controller;
    function finish(areas: OperationalArea[], failed: boolean) {
      if (!signal.aborted && readStoredAccessToken() === token)
        setResult({ token, generation, areas, failed });
    }
    void loadAreas(token, signal).then(
      data => finish(data, false),
      () => finish([], true)
    );
    return () => controller.abort();
  }, [token, generation]);

  // Never offer a prior session's options while another request is pending.
  const current =
    result?.token === token && result.generation === generation ? result : null;
  const areas = current?.areas ?? [];
  return {
    areas,
    loading: !current,
    failed: !!current?.failed,
    retry: () => setGeneration(n => n + 1),
    valid: (role: UserRole, name: string) =>
      !!current && !current.failed && validAssignment(role, name, areas),
  };
}
