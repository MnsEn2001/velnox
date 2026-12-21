"use client";
import {createContext,useContext,useState} from "react";

const BuyerSession = createContext(null);
export function BuyerSessionProvider({children}) {
  // Memory only; no bearer credentials in storage, URLs, or exported pages.
  const [session,setSession]=useState(null);
  return <BuyerSession.Provider value={{session,setSession}}>{children}</BuyerSession.Provider>;
}
export const useBuyerSession=()=>useContext(BuyerSession);
