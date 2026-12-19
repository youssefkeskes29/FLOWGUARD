// Product catalogue state for the pages that need it (Products, Production, Overview).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/http';
import type { Product } from '../api/contract';

export function useProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    try {
      const r = await api.products();
      setProducts(r.products);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  const active = products.find((p) => p.active) ?? null;
  return { products, active, error, loaded, reload };
}

/** The four bottle sizes the factory fills (site). Free values are allowed too. */
export const SIZES_ML = [350, 500, 650, 1000];
export const sizeLabel = (ml: number) => (ml >= 1000 ? `${ml / 1000} L` : `${ml} ml`);
