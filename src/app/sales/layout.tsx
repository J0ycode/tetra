import { OfflineSync } from "./_offline/OfflineSync";

export default function SalesLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <OfflineSync />
    </>
  );
}
