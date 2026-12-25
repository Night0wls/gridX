import { Check, X } from 'lucide-react';
function PermissionMark({ allowed }: { allowed: boolean }) {
  return allowed ? (
    <span
      aria-label="Allowed"
      className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#EAF8F0] text-[#18794E]"
    >
      <Check className="h-3.5 w-3.5" />
    </span>
  ) : (
    <span
      aria-label="Not available in this role"
      className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#F1F4F8] text-[#94A3B8]"
    >
      <X className="h-3.5 w-3.5" />
    </span>
  );
}

export function AdminPermissionMatrix() {
  return (
    <section className="overflow-hidden rounded-2xl border border-[#E2EAF5] bg-white shadow-sm">
      <div className="border-b border-[#EAF0F7] px-5 py-5">
        <h3 className="text-base font-bold text-[#17243C]">
          Role Permissions Matrix
        </h3>

        <p className="mt-1 text-xs text-[#8492A8]">
          Current GridX role-based navigation and administrative access design.
          This is a reference matrix, not a live permissions API.
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-left text-xs">
          <thead className="bg-[#F8FAFD] text-[#64748B]">
            <tr>
              <th className="px-5 py-4 font-semibold">Workspace / Action</th>
              <th className="px-5 py-4 text-center font-semibold">
                Super Admin
              </th>
              <th className="px-5 py-4 text-center font-semibold">
                Area Engineer
              </th>
              <th className="px-5 py-4 text-center font-semibold">
                Field Surveyor
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[#EAF0F7]">
            {[
              {
                name: 'View GIS Workspace',
                permissions: [true, true, true],
              },
              {
                name: 'View Analytics Workspace',
                permissions: [true, true, false],
              },
              {
                name: 'View Planning Workspace',
                permissions: [true, true, false],
              },
              {
                name: 'View Maintenance Reports',
                permissions: [true, true, false],
              },
              {
                name: 'Create Users',
                permissions: [true, false, false],
              },
              {
                name: 'View Field Survey Workspace',
                permissions: [true, true, true],
              },
              {
                name: 'Open Super Admin Panel',
                permissions: [true, false, false],
              },
              {
                name: 'Manage User Roles',
                permissions: [true, false, false],
              },
              {
                name: 'Update Electrical Rules',
                permissions: [true, false, false],
              },
            ].map(row => (
              <tr key={row.name}>
                <td className="px-5 py-4 font-medium text-[#17243C]">
                  {row.name}
                </td>

                {row.permissions.map((allowed, index) => (
                  <td
                    key={`${row.name}-${index}`}
                    className="px-5 py-4 text-center"
                  >
                    <PermissionMark allowed={allowed} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
