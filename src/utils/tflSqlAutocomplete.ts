export interface SqlColumnMeta {
  columnName: string;
  dataType: string;
  isNullable: boolean;
}

export interface SqlTableMeta {
  datasetId: 'tfl_warehouse' | 'tfl_analytics' | 'tfl_live';
  tableName: string;
  fullName: string;
  tableType: 'BASE TABLE' | 'VIEW';
  rowCount: number;
  description: string;
  columns: SqlColumnMeta[];
}

export interface SqlDatasetMeta {
  id: 'tfl_warehouse' | 'tfl_analytics' | 'tfl_live';
  label: string;
  title: string;
  description: string;
  tables: SqlTableMeta[];
}

export type SqlStoredValuesMap = Record<string, string[]>;

export type SqlSuggestionKind =
  | 'dataset'
  | 'table'
  | 'view'
  | 'column'
  | 'value'
  | 'keyword';

export interface SqlAutocompleteSuggestion {
  id: string;
  kind: SqlSuggestionKind;
  label: string;
  insertText: string;
  detail: string;
  matchRange?: [number, number];
  keepOpenAfterInsert?: boolean;
  appendClosingQuote?: boolean;
  score: number;
}

export interface SqlAutocompleteResult {
  suggestions: SqlAutocompleteSuggestion[];
  replaceStart: number;
  replaceEnd: number;
  contextHint: string;
}

const SQL_KEYWORDS_AND_FUNCTIONS: Array<{ label: string; insertText: string; detail: string }> = [
  { label: 'SELECT', insertText: 'SELECT ', detail: 'SQL clause' },
  { label: 'DISTINCT', insertText: 'DISTINCT ', detail: 'SQL modifier' },
  { label: 'FROM', insertText: 'FROM ', detail: 'SQL clause' },
  { label: 'WHERE', insertText: 'WHERE ', detail: 'Filter condition' },
  { label: 'AND', insertText: 'AND ', detail: 'Logical operator' },
  { label: 'OR', insertText: 'OR ', detail: 'Logical operator' },
  { label: 'NOT', insertText: 'NOT ', detail: 'Logical negation' },
  { label: 'IN', insertText: 'IN ', detail: 'Set membership' },
  { label: 'BETWEEN', insertText: 'BETWEEN ', detail: 'Range predicate' },
  { label: 'ILIKE', insertText: 'ILIKE ', detail: 'Case-insensitive pattern match' },
  { label: 'LIKE', insertText: 'LIKE ', detail: 'Pattern match' },
  { label: 'IS NULL', insertText: 'IS NULL', detail: 'Null check' },
  { label: 'IS NOT NULL', insertText: 'IS NOT NULL', detail: 'Non-null check' },
  { label: 'AS', insertText: 'AS ', detail: 'Alias keyword' },
  { label: 'JOIN', insertText: 'JOIN ', detail: 'Inner join' },
  { label: 'LEFT JOIN', insertText: 'LEFT JOIN ', detail: 'Left outer join' },
  { label: 'INNER JOIN', insertText: 'INNER JOIN ', detail: 'Inner join' },
  { label: 'ON', insertText: 'ON ', detail: 'Join predicate' },
  { label: 'GROUP BY', insertText: 'GROUP BY ', detail: 'Aggregation grouping' },
  { label: 'HAVING', insertText: 'HAVING ', detail: 'Group filter' },
  { label: 'ORDER BY', insertText: 'ORDER BY ', detail: 'Result sort order' },
  { label: 'DESC', insertText: 'DESC', detail: 'Descending sort' },
  { label: 'ASC', insertText: 'ASC', detail: 'Ascending sort' },
  { label: 'LIMIT', insertText: 'LIMIT ', detail: 'Row count limit' },
  { label: 'OFFSET', insertText: 'OFFSET ', detail: 'Result offset' },
  { label: 'WITH', insertText: 'WITH ', detail: 'Common table expression (CTE)' },
  { label: 'UNION ALL', insertText: 'UNION ALL\n', detail: 'Combine query results' },
  { label: 'CASE WHEN', insertText: 'CASE WHEN  THEN  ELSE  END', detail: 'Conditional expression' },
  { label: 'COUNT(*)', insertText: 'COUNT(*)', detail: 'Aggregate count' },
  { label: 'COUNT(DISTINCT )', insertText: 'COUNT(DISTINCT )', detail: 'Distinct count' },
  { label: 'SUM()', insertText: 'SUM()', detail: 'Aggregate sum' },
  { label: 'AVG()', insertText: 'AVG()', detail: 'Aggregate average' },
  { label: 'MIN()', insertText: 'MIN()', detail: 'Aggregate minimum' },
  { label: 'MAX()', insertText: 'MAX()', detail: 'Aggregate maximum' },
  { label: 'ROUND()', insertText: 'ROUND(::numeric, 1)', detail: 'Numeric rounding' },
  { label: 'COALESCE()', insertText: 'COALESCE(, )', detail: 'Fallback on NULL' },
  { label: 'NULLIF()', insertText: 'NULLIF(, 0)', detail: 'Avoid divide-by-zero' },
  { label: 'EXPLAIN', insertText: 'EXPLAIN ', detail: 'Inspect PostgreSQL query plan' },
];

const RESERVED_SQL_WORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'FULL', 'CROSS',
  'ON', 'USING', 'GROUP', 'ORDER', 'BY', 'HAVING', 'LIMIT', 'OFFSET', 'UNION', 'EXCEPT',
  'INTERSECT', 'AS', 'AND', 'OR', 'NOT', 'IN', 'BETWEEN', 'LIKE', 'ILIKE', 'IS', 'NULL',
  'ASC', 'DESC', 'WITH', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'DISTINCT', 'EXPLAIN',
]);

function scanCursorLexState(sqlBeforeCursor: string): {
  inLineComment: boolean;
  inBlockComment: boolean;
  inSingleQuote: boolean;
  singleQuoteStart: number;
  inDoubleQuote: boolean;
} {
  let inLineComment = false;
  let inBlockComment = false;
  let inSingleQuote = false;
  let singleQuoteStart = -1;
  let inDoubleQuote = false;

  for (let i = 0; i < sqlBeforeCursor.length; i++) {
    const ch = sqlBeforeCursor[i];
    const next = sqlBeforeCursor[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingleQuote) {
      if (ch === "'" && next === "'") {
        i++;
        continue;
      }
      if (ch === "'") {
        inSingleQuote = false;
        singleQuoteStart = -1;
      }
      continue;
    }
    if (inDoubleQuote) {
      if (ch === '"' && next === '"') {
        i++;
        continue;
      }
      if (ch === '"') inDoubleQuote = false;
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'") {
      inSingleQuote = true;
      singleQuoteStart = i;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }
  }

  return {
    inLineComment,
    inBlockComment,
    inSingleQuote,
    singleQuoteStart,
    inDoubleQuote,
  };
}

function scoreMatch(candidate: string, query: string): { matched: boolean; score: number; range?: [number, number] } {
  if (!query) {
    return { matched: true, score: 40 };
  }
  const cLower = candidate.toLowerCase();
  const qLower = query.toLowerCase();

  if (cLower === qLower) {
    return { matched: true, score: 120, range: [0, candidate.length] };
  }
  if (cLower.startsWith(qLower)) {
    return { matched: true, score: 100 - Math.min(20, candidate.length - query.length), range: [0, query.length] };
  }

  // Word-boundary match after `_`, `.`, space, or `&`
  const boundaryIdx = Math.max(
    cLower.indexOf(`_${qLower}`),
    cLower.indexOf(`.${qLower}`),
    cLower.indexOf(` ${qLower}`)
  );
  if (boundaryIdx >= 0) {
    return {
      matched: true,
      score: 75,
      range: [boundaryIdx + 1, boundaryIdx + 1 + query.length],
    };
  }

  const subIdx = cLower.indexOf(qLower);
  if (subIdx >= 0) {
    return {
      matched: true,
      score: 55 - Math.min(15, subIdx),
      range: [subIdx, subIdx + query.length],
    };
  }

  return { matched: false, score: 0 };
}

function extractReferencedTablesAndAliases(
  sql: string,
  datasets: SqlDatasetMeta[]
): {
  referencedTables: SqlTableMeta[];
  aliasMap: Map<string, SqlTableMeta>;
} {
  const tableLookup = new Map<string, SqlTableMeta>();
  for (const ds of datasets) {
    for (const tbl of ds.tables) {
      tableLookup.set(tbl.tableName.toLowerCase(), tbl);
      tableLookup.set(tbl.fullName.toLowerCase(), tbl);
    }
  }

  const aliasMap = new Map<string, SqlTableMeta>();
  const referencedSet = new Set<SqlTableMeta>();

  // Match FROM/JOIN [dataset.]table [AS] [alias]
  const refRegex =
    /\b(?:FROM|JOIN)\s+[`"]?(?:([a-zA-Z_][a-zA-Z0-9_]*)[`"]?\s*\.\s*[`"]?)?([a-zA-Z_][a-zA-Z0-9_]*)[`"]?(?:\s+(?:AS\s+)?([a-zA-Z_][a-zA-Z0-9_]*))?/gi;

  let m: RegExpExecArray | null;
  while ((m = refRegex.exec(sql)) !== null) {
    const schemaPart = m[1]?.toLowerCase();
    const tblPart = m[2]?.toLowerCase();
    const aliasPart = m[3];

    if (!tblPart) continue;
    const found =
      (schemaPart ? tableLookup.get(`${schemaPart}.${tblPart}`) : undefined) ||
      tableLookup.get(tblPart);
    if (!found) continue;

    referencedSet.add(found);
    aliasMap.set(found.tableName.toLowerCase(), found);
    aliasMap.set(found.fullName.toLowerCase(), found);

    if (aliasPart && !RESERVED_SQL_WORDS.has(aliasPart.toUpperCase())) {
      aliasMap.set(aliasPart.toLowerCase(), found);
    }
  }

  return {
    referencedTables: Array.from(referencedSet),
    aliasMap,
  };
}

function detectQuotedTargetColumn(sqlBeforeQuote: string): string | null {
  // e.g. "WHERE s.line_name = " or "AND category ILIKE " or "WHERE status IN ('Good Service', "
  const eqMatch = sqlBeforeQuote.match(
    /(?:[a-zA-Z_][a-zA-Z0-9_]*\.)?([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:=|!=|<>|LIKE|ILIKE|NOT\s+LIKE|NOT\s+ILIKE)\s*$/i
  );
  if (eqMatch?.[1]) {
    return eqMatch[1].toLowerCase();
  }
  const inMatch = sqlBeforeQuote.match(
    /(?:[a-zA-Z_][a-zA-Z0-9_]*\.)?([a-zA-Z_][a-zA-Z0-9_]*)\s+(?:NOT\s+)?IN\s*\([^)]*$/i
  );
  if (inMatch?.[1]) {
    return inMatch[1].toLowerCase();
  }
  return null;
}

export function getSqlAutocompleteSuggestions(
  sql: string,
  cursorPos: number,
  datasets: SqlDatasetMeta[],
  storedValues: SqlStoredValuesMap,
  forceShow = false
): SqlAutocompleteResult {
  const safeCursor = Math.max(0, Math.min(cursorPos, sql.length));
  const beforeCursor = sql.slice(0, safeCursor);
  const lex = scanCursorLexState(beforeCursor);

  if (lex.inLineComment || lex.inBlockComment) {
    return { suggestions: [], replaceStart: safeCursor, replaceEnd: safeCursor, contextHint: '' };
  }

  const allTables = datasets.flatMap((d) => d.tables);

  // 1. Inside single-quoted string literal -> suggest stored column values
  if (lex.inSingleQuote && lex.singleQuoteStart >= 0) {
    const replaceStart = lex.singleQuoteStart + 1;
    const typedVal = sql.slice(replaceStart, safeCursor);
    const hasClosingQuote = sql[safeCursor] === "'";
    const targetCol = detectQuotedTargetColumn(sql.slice(0, lex.singleQuoteStart));

    const suggestions: SqlAutocompleteSuggestion[] = [];
    const seen = new Set<string>();

    const addValueCandidates = (colKey: string, vals: string[], boost: number) => {
      for (const v of vals) {
        const m = scoreMatch(v, typedVal);
        if (!m.matched) continue;
        const dedupeKey = `${colKey}:${v}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        suggestions.push({
          id: `val:${colKey}:${v}`,
          kind: 'value',
          label: v,
          insertText: v,
          detail: `Stored in ${colKey}`,
          matchRange: m.range,
          appendClosingQuote: !hasClosingQuote,
          score: m.score + boost,
        });
      }
    };

    if (targetCol && storedValues[targetCol]) {
      addValueCandidates(targetCol, storedValues[targetCol], 60);
    } else {
      for (const [colKey, vals] of Object.entries(storedValues)) {
        addValueCandidates(colKey, vals, targetCol ? 0 : 25);
      }
    }

    suggestions.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
    return {
      suggestions: suggestions.slice(0, 24),
      replaceStart,
      replaceEnd: safeCursor,
      contextHint: targetCol ? `Stored ${targetCol} values` : 'Stored table values',
    };
  }

  // 2. Extract identifier/dot token immediately before cursor
  let tokenStart = safeCursor;
  while (tokenStart > 0 && /[a-zA-Z0-9_.$`"]/.test(beforeCursor[tokenStart - 1])) {
    tokenStart--;
  }
  const rawToken = beforeCursor.slice(tokenStart);
  const { referencedTables, aliasMap } = extractReferencedTablesAndAliases(sql, datasets);

  // 2a. Dot-qualified completion: e.g. "tfl_analytics.", "tfl_analytics.dai", "s.", "daily_line_metrics.go"
  if (rawToken.includes('.')) {
    const dotIdx = rawToken.lastIndexOf('.');
    const qualifierRaw = rawToken.slice(0, dotIdx);
    const prefix = rawToken.slice(dotIdx + 1).replace(/[`"]/g, '');
    const replaceStart = tokenStart + dotIdx + 1;

    const cleanParts = qualifierRaw
      .split('.')
      .map((p) => p.replace(/[`"]/g, '').toLowerCase())
      .filter(Boolean);
    const lastQualifier = cleanParts[cleanParts.length - 1] || '';
    const fullQualifier = cleanParts.join('.');

    const datasetMatch = datasets.find((d) => d.id.toLowerCase() === lastQualifier);
    const suggestions: SqlAutocompleteSuggestion[] = [];

    if (datasetMatch) {
      for (const tbl of datasetMatch.tables) {
        const m = scoreMatch(tbl.tableName, prefix);
        if (!m.matched) continue;
        suggestions.push({
          id: `tbl:${tbl.fullName}`,
          kind: tbl.tableType === 'VIEW' ? 'view' : 'table',
          label: tbl.tableName,
          insertText: tbl.tableName,
          detail: `${tbl.tableType === 'VIEW' ? 'View' : 'Table'} · ${tbl.rowCount.toLocaleString()} rows`,
          matchRange: m.range,
          score: m.score + 50,
        });
      }
      suggestions.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
      return {
        suggestions: suggestions.slice(0, 24),
        replaceStart,
        replaceEnd: safeCursor,
        contextHint: `Tables in ${datasetMatch.id}`,
      };
    }

    const tableMatch =
      aliasMap.get(fullQualifier) ||
      aliasMap.get(lastQualifier) ||
      allTables.find(
        (t) =>
          t.fullName.toLowerCase() === fullQualifier ||
          t.tableName.toLowerCase() === lastQualifier
      );

    if (tableMatch) {
      for (const col of tableMatch.columns) {
        const m = scoreMatch(col.columnName, prefix);
        if (!m.matched) continue;
        suggestions.push({
          id: `col:${tableMatch.fullName}.${col.columnName}`,
          kind: 'column',
          label: col.columnName,
          insertText: col.columnName,
          detail: `${col.dataType} · ${tableMatch.tableName}`,
          matchRange: m.range,
          score: m.score + 50,
        });
      }
      suggestions.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
      return {
        suggestions: suggestions.slice(0, 24),
        replaceStart,
        replaceEnd: safeCursor,
        contextHint: `Columns in ${tableMatch.tableName}`,
      };
    }

    return { suggestions: [], replaceStart, replaceEnd: safeCursor, contextHint: '' };
  }

  // 2b. Single identifier token (or empty token after FROM / JOIN / Ctrl+Space)
  const prefix = rawToken.replace(/[`"]/g, '');
  const replaceStart = tokenStart;
  const beforeToken = beforeCursor.slice(0, tokenStart);
  const isRightAfterFromJoin = /\b(?:FROM|JOIN)\s+$/i.test(beforeToken);
  const isInFromJoinClause = /\b(?:FROM|JOIN)\s+[a-zA-Z0-9_`"$.]*$/i.test(beforeCursor);
  const isInWhereExpr = /\b(?:WHERE|AND|OR|ON|HAVING|SELECT|GROUP\s+BY|ORDER\s+BY)\s+[a-zA-Z0-9_`"]*$/i.test(
    beforeCursor
  );

  if (!forceShow && prefix.length === 0 && !isRightAfterFromJoin) {
    return { suggestions: [], replaceStart, replaceEnd: safeCursor, contextHint: '' };
  }

  const suggestions: SqlAutocompleteSuggestion[] = [];

  // Datasets (tfl_warehouse, tfl_analytics, tfl_live)
  for (const ds of datasets) {
    const m = scoreMatch(ds.id, prefix);
    if (!m.matched) continue;
    suggestions.push({
      id: `ds:${ds.id}`,
      kind: 'dataset',
      label: ds.id,
      insertText: `${ds.id}.`,
      detail: `${ds.title} · ${ds.tables.length} items`,
      matchRange: m.range,
      keepOpenAfterInsert: true,
      score: m.score + (isInFromJoinClause ? 48 : 10),
    });
  }

  // Tables & views (match against both tableName and fullName)
  for (const tbl of allTables) {
    const mShort = scoreMatch(tbl.tableName, prefix);
    const mFull = scoreMatch(tbl.fullName, prefix);
    const best = mShort.score >= mFull.score ? mShort : mFull;
    if (!best.matched) continue;

    // Highlight range relative to label (`tbl.fullName`)
    let matchRange = mFull.range;
    if (!matchRange && mShort.range) {
      const offset = tbl.datasetId.length + 1;
      matchRange = [mShort.range[0] + offset, mShort.range[1] + offset];
    }

    suggestions.push({
      id: `tbl:${tbl.fullName}`,
      kind: tbl.tableType === 'VIEW' ? 'view' : 'table',
      label: tbl.fullName,
      insertText: tbl.fullName,
      detail: `${tbl.tableType === 'VIEW' ? 'View' : 'Table'} · ${tbl.rowCount.toLocaleString()} rows`,
      matchRange,
      score: best.score + (isInFromJoinClause ? 52 : 8),
    });
  }

  // Columns (deduplicate by column name so shared columns like line_name don't flood the list)
  if (!isRightAfterFromJoin || prefix.length > 0) {
    const refTableNames = new Set(referencedTables.map((t) => t.fullName));
    const colAgg = new Map<
      string,
      { dataType: string; tables: string[]; inReferenced: boolean }
    >();

    for (const tbl of allTables) {
      const isRef = refTableNames.has(tbl.fullName);
      for (const col of tbl.columns) {
        const existing = colAgg.get(col.columnName);
        if (existing) {
          existing.tables.push(tbl.tableName);
          if (isRef) existing.inReferenced = true;
        } else {
          colAgg.set(col.columnName, {
            dataType: col.dataType,
            tables: [tbl.tableName],
            inReferenced: isRef,
          });
        }
      }
    }

    for (const [colName, meta] of colAgg.entries()) {
      const m = scoreMatch(colName, prefix);
      if (!m.matched) continue;
      const tableSummary =
        meta.tables.length === 1
          ? meta.tables[0]
          : `${meta.tables[0]} +${meta.tables.length - 1} tables`;
      suggestions.push({
        id: `col:${colName}`,
        kind: 'column',
        label: colName,
        insertText: colName,
        detail: `${meta.dataType} · ${tableSummary}`,
        matchRange: m.range,
        score:
          m.score +
          (meta.inReferenced ? 45 : 12) +
          (isInWhereExpr ? 15 : 0) -
          (isInFromJoinClause ? 30 : 0),
      });
    }
  }

  // Stored domain values when typing >= 2 letters unquoted (e.g., Central, Signal, Monday)
  if (prefix.length >= 2 && !isInFromJoinClause) {
    const seenVals = new Set<string>();
    for (const [colKey, vals] of Object.entries(storedValues)) {
      for (const val of vals) {
        const m = scoreMatch(val, prefix);
        if (!m.matched) continue;
        if (seenVals.has(val)) continue;
        seenVals.add(val);
        suggestions.push({
          id: `val_unquoted:${colKey}:${val}`,
          kind: 'value',
          label: `'${val}'`,
          insertText: `'${val}'`,
          detail: `Stored in ${colKey}`,
          matchRange: m.range ? [m.range[0] + 1, m.range[1] + 1] : undefined,
          score: m.score + 5,
        });
      }
    }
  }

  // SQL keywords & aggregate functions
  if (prefix.length >= 1 || forceShow) {
    for (const kw of SQL_KEYWORDS_AND_FUNCTIONS) {
      const m = scoreMatch(kw.label, prefix);
      if (!m.matched) continue;
      suggestions.push({
        id: `kw:${kw.label}`,
        kind: 'keyword',
        label: kw.label,
        insertText: kw.insertText,
        detail: kw.detail,
        matchRange: m.range,
        score: m.score - 5,
      });
    }
  }

  suggestions.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));

  return {
    suggestions: suggestions.slice(0, 24),
    replaceStart,
    replaceEnd: safeCursor,
    contextHint: isInFromJoinClause
      ? 'Datasets & Tables'
      : referencedTables.length > 0
      ? `Scope: ${referencedTables.map((t) => t.tableName).slice(0, 2).join(', ')}`
      : 'All datasets, tables, columns & values',
  };
}
