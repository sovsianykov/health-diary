"use client";

import { createContext, useContext } from "react";

export const ZoneContext = createContext<string | undefined>(undefined);

export function useZone() {
  const zone = useContext(ZoneContext);
  return zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}
