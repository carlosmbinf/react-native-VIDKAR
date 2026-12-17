// Carga la agenda del telefono y descubre cuales numeros tienen Todus.
// toDus no ofrece un directorio: el servidor pregunta por numeros concretos.
import * as Contacts from "expo-contacts/legacy";
import React from "react";

import { callTodus, todusErrorMessage } from "./useTodusAccess";

// Normaliza a formato Cuba (53 + 8 digitos). Devuelve null si no es un movil cubano valido.
export function normalizeCuban(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("0053")) d = d.slice(2);
  if (d.length === 8 && d.startsWith("5")) d = `53${d}`;
  return /^53[5-6]\d{7}$/.test(d) ? d : null;
}

export default function useDeviceContacts() {
  const [state, setState] = React.useState({ status: "idle", people: [], error: "" });
  const [byNumber, setByNumber] = React.useState({});

  const load = React.useCallback(async () => {
    setState((s) => ({ ...s, status: "loading", error: "" }));
    try {
      let numbers = [];
      const names = {};
      const perm = await Contacts.requestPermissionsAsync();
      if (perm.status !== "granted") {
        setState({ status: "denied", people: [], error: "" });
        return;
      }
      const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name] });
      const set = new Set();
      for (const c of data) {
        for (const p of c.phoneNumbers || []) {
          const n = normalizeCuban(p.number);
          if (n) {
            set.add(n);
            names[n] = c.name;
          }
        }
      }
      numbers = [...set];
      setByNumber(names);
      if (!numbers.length) {
        setState({ status: "ready", people: [], error: "" });
        return;
      }
      const people = await callTodus("todus.contacts.discover", numbers);
      setState({ status: "ready", people, error: "" });
    } catch (e) {
      setState({ status: "error", people: [], error: todusErrorMessage(e) });
    }
  }, []);

  return { ...state, load, phoneNames: byNumber };
}
