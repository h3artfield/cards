export type AtlasData = { metrics: boolean; rows: [string, string, number, number, number, number][] };
export type AtlasPoint = { id: string; name: string; x: number; y: number; z: number; cluster: number };
export type CardInfo = {
  id: string;
  name: string;
  type: string;
  mv: number;
  cost: string;
  colors: string[];
  roles: string[];
  actions: string[];
  text: string;
  legal?: boolean;
};
export type Neighbor = CardInfo & { distance: number | null; offset?: number[]; common: string[] };
export type NearData = { center: CardInfo; cards: Neighbor[]; stress?: number };
