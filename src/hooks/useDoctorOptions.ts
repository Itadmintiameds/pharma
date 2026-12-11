import { useCallback, useEffect, useState } from "react";
import { getDoctorPage } from "@/services/DoctorService";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { DoctorRecord } from "@/types/BillingData";

/** Doctors fetched per page: the first page, then one more per scroll. */
const DOCTOR_PAGE_SIZE = 10;

/**
 * The selected pharmacy's referring doctors for a searchable dropdown, a page
 * at a time: the first 10 load up front, the next page when the menu is
 * scrolled to its end (`loadMore`), and typing (`setSearch`) restarts from a
 * server-side search. Wire it to Dropdown's onSearchChange / onLoadMore /
 * hasMore / isLoadingMore.
 */
export const useDoctorOptions = () => {
  const [doctors, setDoctors] = useState<DoctorRecord[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  /** The search + page of the last request that came back; null before any. */
  const [settledKey, setSettledKey] = useState<string | null>(null);
  /**
   * Every doctor seen so far, by id, so a selected doctor can still be named
   * after a search or a reload has dropped them from `doctors`.
   */
  const [known, setKnown] = useState<Map<number, DoctorRecord>>(() => new Map());

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim());
  // A new search starts over from the first page, in the same render, so only
  // one request goes out for it.
  const [appliedSearch, setAppliedSearch] = useState("");
  if (debouncedSearch !== appliedSearch) {
    setAppliedSearch(debouncedSearch);
    setPage(0);
  }

  const requestKey = `${page}|${appliedSearch}`;
  /** Until the very first page arrives. */
  const isLoading = settledKey === null;
  /** A search or a next page is on its way. */
  const isLoadingMore = settledKey !== requestKey;

  useEffect(() => {
    let active = true;

    getDoctorPage({ page, size: DOCTOR_PAGE_SIZE, search: appliedSearch || undefined })
      .then((res) => {
        if (!active) return;
        const content = res.content ?? [];
        setDoctors((prev) => {
          if (page === 0) return content;
          const loaded = new Set(prev.map((d) => d.doctorId));
          return [...prev, ...content.filter((d) => !loaded.has(d.doctorId))];
        });
        setKnown((prev) => {
          const next = new Map(prev);
          content.forEach((d) => next.set(d.doctorId, d));
          return next;
        });
        setHasMore(page + 1 < (res.totalPages ?? 0));
      })
      .catch((err) => {
        if (active) console.error("Failed to fetch doctors:", err);
      })
      .finally(() => {
        if (active) setSettledKey(`${page}|${appliedSearch}`);
      });

    return () => {
      active = false;
    };
  }, [page, appliedSearch]);

  const loadMore = useCallback(() => {
    if (hasMore && !isLoadingMore) setPage((p) => p + 1);
  }, [hasMore, isLoadingMore]);

  /** Puts a doctor just created at the top of the list. */
  const addDoctor = useCallback((doctor: DoctorRecord) => {
    setDoctors((prev) => [doctor, ...prev.filter((d) => d.doctorId !== doctor.doctorId)]);
    setKnown((prev) => new Map(prev).set(doctor.doctorId, doctor));
  }, []);

  const findDoctor = useCallback(
    (doctorId: number | null | undefined) =>
      doctorId == null ? undefined : known.get(doctorId),
    [known]
  );

  /**
   * The loaded doctors, with the selected one added at the top when it isn't
   * among them (another page, or outside the current search), so the field
   * can still show its name.
   */
  const doctorsWithSelected = useCallback(
    (selectedId: number | null | undefined): DoctorRecord[] => {
      const selected = findDoctor(selectedId);
      if (!selected || doctors.some((d) => d.doctorId === selected.doctorId)) {
        return doctors;
      }
      return [selected, ...doctors];
    },
    [doctors, findDoctor]
  );

  return {
    doctors,
    doctorsWithSelected,
    findDoctor,
    addDoctor,
    setSearch,
    loadMore,
    hasMore,
    isLoading,
    isLoadingMore,
  };
};
