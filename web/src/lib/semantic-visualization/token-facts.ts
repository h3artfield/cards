// Token entries are a second path from a maker. A Dragon spell and the
// Dragon tokens it creates are different events with different restrictions.
export function tokenFacts(text:string) {
  const rows:{type:string;power:number;flying:boolean}[]=[];
  for(const match of text.toLowerCase().matchAll(/\bcreate(?:s)? (?:a |an |one |two |three |four |five |six |x |that many )?(\d+)\/\d+ ([a-z -]+?) creature tokens?\b([^.\n]*)/g)){
    const clause=text.toLowerCase().slice(0,match.index).split(/[.,\n]/).at(-1)??"";
    if(/opponent|target player|they |that player|controller /.test(clause))continue;
    const types=match[2].split(/\s+/).filter(t=>!["and","white","blue","black","red","green","colorless","artifact","legendary","enchantment"].includes(t));
    for(const type of types) rows.push({type,power:Number(match[1]),flying:/\bflying\b/.test(match[3])});
  }
  return rows;
}

export function tokenEntryReason(facts:ReturnType<typeof tokenFacts>,text:string) {
  for(const clause of text.toLowerCase().matchAll(/whenever ([^,.\n]+),/g)){
    const gate=clause[1];
    if(/nontoken|opponent|cast|target|only|attacking|another player/.test(gate)) continue;
    for(const token of facts){
      const what=token.type[0].toUpperCase()+token.type.slice(1);
      const threshold=gate.match(/^(?:another|a|one or more) creatures? (?:you control )?with power (\d+) or (greater|less) (?:you control )?enters?$/);
      if(threshold&&(threshold[2]==="greater"?token.power>=+threshold[1]:token.power<=+threshold[1]))
        return "A "+token.power+"-power "+what+" token meets the printed power test before modifiers";
      if(token.flying&&/^(?:a|another) creature you control with flying enters$/.test(gate))
        return "The "+what+" token has flying as it enters";
      const type=gate.match(/(?:^| or )(?:an?|another) ([a-z-]+) you control enters$/)?.[1];
      if(type===token.type)return "The "+what+" token enters under your control without being cast";
    }
  }
  return "";
}
