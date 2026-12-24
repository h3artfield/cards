// These are visual families only. "ghost" is a possible depiction, not an Oracle type.
const subjects:Record<string,readonly string[]>={
  "sea-creature":["crab","lobster","starfish","eel","whale","shark","fish","jellyfish","octopus","stingray","merfolk","trilobite"],
  "undead":["ghost","skeleton","vampire","zombie"],
  "big-cat":["lion","tiger","leopard","panther"],
  "weapon":["sword","mace"],
};
export function artSubjects(motif?:string){
  if(!motif)return [];
  return [motif,...Object.keys(subjects).filter(k=>subjects[k].includes(motif))];
}
