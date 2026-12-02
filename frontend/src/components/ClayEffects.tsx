"use client";
import { Aurora, useGlobalRipple } from "./motion";

/** Site-wide visual layer of the Clay Aurora design: animated aurora background + button ripple. */
export function ClayEffects() {
  useGlobalRipple();
  return <Aurora />;
}
