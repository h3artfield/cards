
// Extract condition and consequence from the same printed clause. These
// describe function, not a proof that two cards form a combo.
export function mechanicFeatures(oracle:string) {
  const gate=new Set<string>(), outcome=new Set<string>(), mana=new Set<string>(), engine=new Set<string>();
  const clauses=oracle.toLowerCase().replace(/\([^()]*\)/g,"").split(/[\n.]/);
  for(const clause of clauses) {
    const parts=clause.match(/\b(?:when|whenever|at the beginning of|if) (.*?), (.*)/);
    const left=parts?.[1]??"", right=parts?.[2]??clause;
    const conditions:string[]=[],effects:string[]=[];
    if(left){
      if(/\benters?\b/.test(left))conditions.push("enters");
      if(/\battacks?\b/.test(left))conditions.push("attacks");
      if(/deals? combat damage/.test(left))conditions.push("combat hit");
      if(/\b(?:dies|die)\b/.test(left))conditions.push("dies");
      if(/\byou cast\b/.test(left))conditions.push("cast");
      if(/\byou draw\b/.test(left))conditions.push("draw");
      if(/gain life/.test(left))conditions.push("life gain");
      if(/\bsacrifice/.test(left))conditions.push("sacrifice");
      if(/nontoken/.test(left))conditions.push("nontoken only");
      if(/deathtouch/.test(left))conditions.push("requires deathtouch");
      if(/second|first time/.test(left))conditions.push("limited event");
      const tribe=left.match(/\b(?:an?|another|one or more|other) (?:nontoken )?([a-z-]+) (?:you control )?(?:enter|attack|die|deal|spell)/);
      if(tribe)conditions.push("subject "+tribe[1]);
    }
    if(/\bpoison counters?\b/.test(right))effects.push("poison");
    if(/\bproliferate\b/.test(right))effects.push("proliferate");
    if(/damage to any target/.test(right))effects.push("direct damage");
    if(/damage to each opponent|each opponent loses/.test(right))effects.push("table drain");
    if(/(?:damage equal to|deals? x damage)/.test(right))effects.push("variable damage");
    if(/number of (?:[a-z]+ )?you control|number of [a-z]+s you control/.test(right))effects.push("scales with board");
    if(/create[s]? .*(?:creature token|copy of)/.test(right))effects.push("creature tokens");
    if(/create[s]? .*treasure/.test(right))effects.push("treasure");
    if(/draw (?:a|one|two|three|that many|x|\d+) cards?/.test(right))effects.push("draw");
    if(/\byou win the game\b/.test(right))effects.push("win clause");
    if(/put .*\+1\/\+1 counter/.test(right))effects.push("grow creatures");
    if(/additional combat/.test(right))effects.push("extra combat");
    if(/untap target/.test(right))effects.push("untap");
    if(/return .*from your graveyard/.test(right))effects.push("recur");
    if(/search your library/.test(right))effects.push("tutor");
    if(/take (?:an|two) extra turn/.test(right))effects.push("extra turn");
    if(/counter target/.test(right))effects.push("counter");
    const pool=right.match(/\badd ((?:\{[wubrgc]\})+)/);
    if(pool){
      mana.add("produces "+pool[1]);mana.add("quantity "+pool[1].length/3);
      if(/\{t\}/.test(right))mana.add("tap for mana");
      if(/\bsacrifice\b/.test(right))mana.add("one shot");
    }
    for(const g of conditions){gate.add(g);for(const e of effects)engine.add(g+" → "+e)}
    for(const e of effects)outcome.add(e);
  }
  return {gate:[...gate],outcome:[...outcome],mana:[...mana],engine:[...engine]};
}
