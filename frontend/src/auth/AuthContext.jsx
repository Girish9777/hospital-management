import { createContext, useContext, useEffect, useState } from "react";
import { api, resetCsrf } from "../lib/api";
import { setClinicTimeZone } from "../lib/date";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api("/auth/me", { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) {
          setClinicTimeZone(result.clinicTimeZone);
          setUser(result.user);
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted && failure.status !== 401)
          setError(failure.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const expired = () => {
      setUser(null);
      resetCsrf();
    };
    window.addEventListener("careflow:unauthorized", expired);
    return () => window.removeEventListener("careflow:unauthorized", expired);
  }, []);
  async function login(credentials) {
    const result = await api("/auth/login", {
      method: "POST",
      body: credentials,
    });
    setClinicTimeZone(result.clinicTimeZone);
    setUser(result.user);
    setError("");
  }
  async function logout() {
    await api("/auth/logout", { method: "POST" });
    setUser(null);
    resetCsrf();
  }
  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        error,
        login,
        logout,
        retry: () => setRevision((v) => v + 1),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
