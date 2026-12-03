/** Shown on a tab someone reached by URL without access to it (support teams only see the tabs
 * their team was given, so this is rare). */
export function NoAccess({ title, what }: { title: string; what: string }) {
  return (
    <div className="p-4 sm:p-8">
      <h2 className="font-serif text-xl text-ink">{title}</h2>
      <p className="mt-3 rounded border border-brass-200 bg-brass-50 px-4 py-2.5 text-sm text-brass-600">
        Your team doesn&apos;t have access to {what}. Ask the event owner if you need it.
      </p>
    </div>
  );
}
