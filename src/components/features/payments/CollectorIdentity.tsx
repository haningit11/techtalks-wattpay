"use client";

import { createContext, useContext, type ReactNode } from "react";

const CollectorIdentityContext = createContext("Payment Collector");

export function CollectorIdentityProvider({ name, children }: { name: string; children: ReactNode }) {
  return <CollectorIdentityContext.Provider value={name}>{children}</CollectorIdentityContext.Provider>;
}

export function useCollectorIdentity() {
  return useContext(CollectorIdentityContext);
}
