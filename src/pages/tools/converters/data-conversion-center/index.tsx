import { useMemo, useState } from 'react';
import { ToolComponentProps } from '@tools/defineTool';
import {
  Conversion,
  csvToJson,
  jsonToCsv,
  jsonToXml,
  jsonToYaml,
  makeCsv,
  parseDelimited,
  rowsToXlsx,
  sqlToCsv,
  xlsxToRows,
  xmlToJson,
  yamlToJson
} from './service';
import './style.css';

const choices: {
  id: Conversion;
  label: string;
  from: string;
  to: string;
  hint: string;
}[] = [
  {
    id: 'csv-xlsx',
    label: 'CSV to Excel workbook',
    from: 'CSV',
    to: 'Excel (.xlsx)',
    hint: 'The first row becomes the header. Cells are preserved as text.'
  },
  {
    id: 'xlsx-csv',
    label: 'Excel workbook to CSV',
    from: 'Excel (.xlsx)',
    to: 'CSV',
    hint: 'Exports the first worksheet as a comma-separated file.'
  },
  {
    id: 'json-xlsx',
    label: 'JSON to Excel workbook',
    from: 'JSON',
    to: 'Excel (.xlsx)',
    hint: 'Convert an object or an array of objects into a worksheet.'
  },
  {
    id: 'csv-json',
    label: 'CSV to JSON',
    from: 'CSV',
    to: 'JSON',
    hint: 'Uses the first row as field names. CSV fields are preserved as strings.'
  },
  {
    id: 'json-csv',
    label: 'JSON to CSV',
    from: 'JSON',
    to: 'CSV',
    hint: 'Converts an object or array of objects. Nested values become JSON in their cell.'
  },
  {
    id: 'xml-json',
    label: 'XML to JSON',
    from: 'XML',
    to: 'JSON',
    hint: 'Preserves XML attributes with an @_ prefix.'
  },
  {
    id: 'json-xml',
    label: 'JSON to XML',
    from: 'JSON',
    to: 'XML',
    hint: 'Wraps the input object or array in a <root> element.'
  },
  {
    id: 'yaml-json',
    label: 'YAML to JSON',
    from: 'YAML',
    to: 'JSON',
    hint: 'Supports common mappings, lists, scalar values, and comments.'
  },
  {
    id: 'json-yaml',
    label: 'JSON to YAML',
    from: 'JSON',
    to: 'YAML',
    hint: 'Converts nested JSON objects and arrays to plain YAML.'
  },
  {
    id: 'sql-csv',
    label: 'SQL INSERT to CSV',
    from: 'SQL',
    to: 'CSV',
    hint: 'Extracts rows from INSERT statements with explicit column names.'
  },
  {
    id: 'tsv-csv',
    label: 'TSV to CSV',
    from: 'TSV',
    to: 'CSV',
    hint: 'Preserves quoted tabs, commas, and line breaks in cells.'
  },
  {
    id: 'csv-tsv',
    label: 'CSV to TSV',
    from: 'CSV',
    to: 'TSV',
    hint: 'Preserves quoted tabs, commas, and line breaks in cells.'
  }
];
const maxSize = 25 * 1024 * 1024;
export default function DataConversionCenter({ title }: ToolComponentProps) {
  const [id, setId] = useState<Conversion>('csv-xlsx');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [output, setOutput] = useState('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const choice = choices.find((item) => item.id === id)!;
  const accept = useMemo(
    () =>
      id === 'csv-xlsx'
        ? '.csv,text/csv'
        : id === 'xlsx-csv'
          ? '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : id === 'json-xlsx'
            ? '.json,application/json'
            : id === 'csv-json' || id === 'csv-tsv'
              ? '.csv,text/csv'
              : id === 'tsv-csv'
                ? '.tsv,text/tab-separated-values'
                : id === 'xml-json'
                  ? '.xml,text/xml,application/xml'
                  : id === 'yaml-json'
                    ? '.yaml,.yml,text/yaml'
                    : id === 'sql-csv'
                      ? '.sql,text/plain'
                      : '.json,application/json',
    [id]
  );
  const pick = async (next?: File) => {
    setFile(next ?? null);
    setOutput('');
    setBlob(null);
    setError('');
    if (!next) {
      setText('');
      return;
    }
    if (next.size > maxSize) {
      setError('Choose a file smaller than 25 MB.');
      setText('');
      return;
    }
    try {
      setText(
        id === 'xlsx-csv'
          ? `Loaded ${next.name} (${(next.size / 1024).toFixed(1)} KB)`
          : await next.text()
      );
    } catch {
      setError('Could not read that file in this browser.');
    }
  };
  const convert = async () => {
    setBusy(true);
    setError('');
    setOutput('');
    setBlob(null);
    try {
      let result: string | Blob;
      if (id === 'xlsx-csv') {
        if (!file) throw Error('Choose an Excel .xlsx file first.');
        const rows = await xlsxToRows(await file.arrayBuffer());
        result = makeCsv(rows);
      } else if (id === 'csv-xlsx' || id === 'json-xlsx') {
        const source = file ? await file.text() : text;
        if (!source.trim()) throw Error('Paste data or choose a file first.');
        const rows =
          id === 'csv-xlsx'
            ? parseDelimited(source)
            : (() => {
                const value: unknown = JSON.parse(source);
                const items = Array.isArray(value) ? value : [value];
                if (
                  !items.length ||
                  !items.every(
                    (x) => x && typeof x === 'object' && !Array.isArray(x)
                  )
                )
                  throw Error('Use a JSON object or an array of objects.');
                const headers = [
                  ...new Set(items.flatMap((x) => Object.keys(x)))
                ];
                return [
                  headers,
                  ...items.map((x) =>
                    headers.map((k) => (x as Record<string, unknown>)[k] ?? '')
                  )
                ];
              })();
        result = await rowsToXlsx(rows);
      } else {
        const source = file ? await file.text() : text;
        if (!source.trim()) throw Error('Paste data or choose a file first.');
        switch (id) {
          case 'csv-json':
            result = csvToJson(source);
            break;
          case 'json-csv':
            result = jsonToCsv(source);
            break;
          case 'xml-json':
            result = xmlToJson(source);
            break;
          case 'json-xml':
            result = jsonToXml(source);
            break;
          case 'yaml-json':
            result = yamlToJson(source);
            break;
          case 'json-yaml':
            result = jsonToYaml(source);
            break;
          case 'sql-csv':
            result = sqlToCsv(source);
            break;
          case 'tsv-csv':
            result = makeCsv(parseDelimited(source, '\t'));
            break;
          case 'csv-tsv':
            result = makeCsv(parseDelimited(source));
            break;
          default:
            throw Error('Unsupported conversion.');
        }
      }
      if (result instanceof Blob) {
        setBlob(result);
        setOutput(`Ready to download · ${(result.size / 1024).toFixed(1)} KB`);
      } else setOutput(result);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Conversion failed. Check the input format and try again.'
      );
    } finally {
      setBusy(false);
    }
  };
  const download = () => {
    if (!blob && !output) return;
    const binary =
      blob ?? new Blob([output], { type: 'text/plain;charset=utf-8' });
    const ext = choice.to.includes('xlsx')
      ? 'xlsx'
      : choice.to === 'CSV'
        ? 'csv'
        : choice.to === 'TSV'
          ? 'tsv'
          : choice.to.toLowerCase();
    const url = URL.createObjectURL(binary);
    const a = document.createElement('a');
    a.href = url;
    a.download = `converted-data.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="data-center">
      <header>
        <span>STRUCTURED DATA · PRIVATE BY DESIGN</span>
        <h2>{title}</h2>
        <p>Convert tables and structured data right in your browser.</p>
      </header>
      <label className="data-format">
        Choose a conversion
        <select
          value={id}
          onChange={(e) => {
            setId(e.target.value as Conversion);
            setFile(null);
            setText('');
            setOutput('');
            setBlob(null);
            setError('');
          }}
        >
          {choices.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <section className="data-convert-card">
        <div className="data-convert-heading">
          <div>
            <span>{choice.from}</span>
            <b>→</b>
            <span>{choice.to}</span>
          </div>
          <p>{choice.hint}</p>
        </div>
        <label className="data-file-pick">
          Choose a file (optional)
          <input
            type="file"
            accept={accept}
            onChange={(e) => void pick(e.target.files?.[0])}
          />
        </label>
        <p className="data-private-note">
          Files stay on this device. Maximum input size: 25 MB.
        </p>
        <label className="data-editor">
          Input
          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setFile(null);
              setOutput('');
              setBlob(null);
            }}
            rows={12}
            spellCheck={false}
            placeholder={`Paste ${choice.from} data here, or choose a file above.`}
          />
        </label>
        <div className="data-actions">
          <button
            type="button"
            className="data-primary"
            disabled={busy || (!text.trim() && !file)}
            onClick={() => void convert()}
          >
            {busy ? 'Converting…' : 'Convert'}
          </button>
          {(output || blob) && (
            <button type="button" onClick={download}>
              Download {choice.to}
            </button>
          )}
        </div>
        {error && (
          <p className="data-error" role="alert">
            {error}
          </p>
        )}
        {output && (
          <label className="data-editor data-output">
            Output
            <textarea value={output} readOnly rows={12} spellCheck={false} />
          </label>
        )}
      </section>
      <p className="data-support-note">
        Excel import supports .xlsx workbooks and exports the first worksheet.
        Macro-enabled workbooks and legacy .xls files aren’t supported. CSV
        values are kept as text unless Excel recognizes numeric cells.
      </p>
    </div>
  );
}
