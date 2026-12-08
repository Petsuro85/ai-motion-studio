// 依存なしの検証器。このリポジトリのschemaで使うキーワードだけを扱う。
export function checkSchema(value, rule, path = '設定', document = rule, errors = []) {
  if(rule.oneOf) {
    const matches=rule.oneOf.filter(sub=>checkSchema(value,sub,path,document,[]).length===0);
    if(matches.length!==1) {
      // 値の型に合う形式があれば、その形式での具体的な誤りを伝える
      const kind=Array.isArray(value)?'array':typeof value;
      const sub=matches.length?null:rule.oneOf.find(r=>r.type===kind || (r.type==='integer' && kind==='number'));
      if(sub) checkSchema(value,sub,path,document,errors);
      else errors.push(`${path}：${rule.description || 'スキーマのいずれか一つの形式に一致させてください'}`);
    }
  }
  if (rule.$ref) {
    if (!rule.$ref.startsWith('#/')) throw new Error('スキーマ：参照は同じファイル内にしてください');
    const target = rule.$ref.slice(2).split('/').reduce((node,key)=>node?.[key],document);
    if (!target) throw new Error(`スキーマ：参照先がありません（${rule.$ref}）`);
    return checkSchema(value,target,path,document,errors);
  }
  const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  if (rule.type && !(rule.type === 'integer' ? Number.isInteger(value) : type === rule.type)) {
    errors.push(`${path}：${{object:'項目のまとまり',array:'一覧',string:'文字列',number:'数値',integer:'整数'}[rule.type]}にしてください`); return errors;
  }
  if (rule.enum && !rule.enum.includes(value)) errors.push(`${path}：${rule.enum.join('・')}から選んでください`);
  if (rule.const !== undefined && value !== rule.const) errors.push(`${path}：${rule.const}にしてください`);
  if (rule.minimum !== undefined && value < rule.minimum) errors.push(`${path}：${rule.minimum}以上にしてください`);
  if (rule.exclusiveMinimum !== undefined && value <= rule.exclusiveMinimum) errors.push(`${path}：${rule.exclusiveMinimum}より大きくしてください`);
  if (rule.maximum !== undefined && value > rule.maximum) errors.push(`${path}：${rule.maximum}以下にしてください`);
  if (rule.multipleOf && value % rule.multipleOf !== 0) errors.push(`${path}：${rule.multipleOf}の倍数にしてください`);
  if (type === 'string') {
    const length = [...value].length;
    if (rule.minLength !== undefined && length < rule.minLength) errors.push(`${path}：${rule.minLength}文字以上にしてください`);
    if (rule.maxLength !== undefined && length > rule.maxLength) errors.push(`${path}：${rule.maxLength}文字以内にしてください（今：${length}文字）`);
    if (rule.pattern && !new RegExp(rule.pattern).test(value)) errors.push(`${path}：${rule.description || '書き方を確認してください'}`);
  }
  if (type === 'object') {
    for (const key of rule.required || []) if (!(key in value)) errors.push(`${path}.${key}：必須項目がありません`);
    for (const [key,v] of Object.entries(value)) {
      const sub=rule.properties?.[key] ?? rule.additionalProperties;
      if (sub === false) errors.push(`${path}.${key}：この項目は使えません。項目名を確認してください`);
      else if (sub && typeof sub === 'object') checkSchema(v,sub,`${path}.${key}`,document,errors);
    }
  }
  if (type === 'array') {
    if (rule.minItems !== undefined && value.length < rule.minItems) errors.push(`${path}：少なくとも${rule.minItems}項目必要です`);
    if (rule.maxItems !== undefined && value.length > rule.maxItems) errors.push(`${path}：${rule.maxItems}項目以内にしてください`);
    if (rule.uniqueItems && new Set(value.map(v=>JSON.stringify(v))).size !== value.length) errors.push(`${path}：同じ項目が重複しています`);
    if (rule.items) value.forEach((v,i)=>checkSchema(v,rule.items,`${path}[${i}]`,document,errors));
  }
  return errors;
}
