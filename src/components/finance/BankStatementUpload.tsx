import { useState, useRef } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Upload, Download } from 'lucide-react';
import { useBulkImportTransactions } from '@/hooks/useBankTransactions';
import * as XLSX from 'xlsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/hooks/use-toast';

interface ParsedRow {
  transaction_date: string;
  amount: number;
  reference_number: string;
  narration: string;
  payment_mode: string;
  branch_code?: string;
}

const HEADER_ALIASES = {
  date: ['value date', 'transaction date', 'txn date', 'tran date', 'date'],
  credit: ['credit', 'credit amount', 'cr amount', 'deposit'],
  amountFallback: ['amount', 'cr'],
  ref: ['ref no', 'cheque no', 'reference', 'ref', 'utr', 'transaction id', 'txn id'],
  description: ['description', 'narration', 'particulars', 'remarks', 'detail'],
  branch: ['branch code', 'branch co', 'branch'],
  mode: ['mode', 'payment mode', 'type', 'channel'],
};

function cellText(value: unknown): string {
  if (value == null) return '';
  return String(value).replace(/\u00a0/g, ' ').trim();
}

function normalizeHeader(value: unknown): string {
  return cellText(value).toLowerCase().replace(/\s+/g, ' ');
}

function findHeaderIndex(headers: string[], patterns: string[]): number {
  return headers.findIndex((h) => patterns.some((p) => h.includes(p)));
}

function isHeaderRow(cells: unknown[]): boolean {
  const joined = cells.map(normalizeHeader).join(' | ');
  const hasValueDate = HEADER_ALIASES.date.some((p) => joined.includes(p));
  const hasCredit =
    HEADER_ALIASES.credit.some((p) => joined.includes(p)) ||
    HEADER_ALIASES.amountFallback.some((p) => joined.includes(p));
  return hasValueDate && hasCredit;
}

/** Convert Excel serial / DD-MM-YYYY / DD-Mon-YY into YYYY-MM-DD. */
function normalizeDate(value: unknown): string {
  if (value == null || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value)) {
    const d = XLSX.SSF.parse_date_code(value);
    if (!d) return '';
    return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }

  const raw = cellText(value);
  if (!raw) return '';

  const dmy = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }

  const mon = raw.match(/^(\d{1,2})[\/\-]([A-Za-z]{3})[\/\-](\d{2,4})$/);
  if (mon) {
    const months: Record<string, string> = {
      jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
      jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
    };
    const mm = months[mon[2].toLowerCase()];
    if (mm) {
      const year = mon[3].length === 2 ? `20${mon[3]}` : mon[3];
      return `${year}-${mm}-${mon[1].padStart(2, '0')}`;
    }
  }

  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  return raw;
}

function parseAmount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const cleaned = cellText(value).replace(/,/g, '').replace(/₹/g, '').trim();
  if (!cleaned) return 0;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function inferMode(description: string, explicit?: string) {
  if (explicit && explicit.trim()) return explicit.trim();
  const d = description.toUpperCase();
  if (d.includes('UPI')) return 'UPI';
  if (d.includes('IMPS')) return 'IMPS';
  if (d.includes('NEFT')) return 'NEFT';
  if (d.includes('RTGS')) return 'RTGS';
  if (d.includes('CASH')) return 'CASH';
  return 'NEFT';
}

/**
 * Read worksheet as rows, skip bank preamble (Account Number / Account Name / dates),
 * and locate the Value Date + Credit header row.
 */
function parseBankStatementSheet(ws: XLSX.WorkSheet): ParsedRow[] {
  const matrix = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, {
    header: 1,
    defval: '',
    raw: true,
  });

  if (!matrix.length) {
    throw new Error('No data found in file');
  }

  let headerRowIndex = matrix.findIndex((row) => isHeaderRow(row || []));
  if (headerRowIndex < 0) {
    // Fallback: first row that mentions Value Date
    headerRowIndex = matrix.findIndex((row) =>
      (row || []).some((c) => normalizeHeader(c).includes('value date')),
    );
  }

  if (headerRowIndex < 0) {
    const preview = matrix
      .slice(0, 5)
      .map((r) => (r || []).map(cellText).filter(Boolean).join(' | '))
      .filter(Boolean)
      .join(' · ');
    throw new Error(
      `Could not find Value Date / Credit header row. File starts with: ${preview || '(empty)'}`,
    );
  }

  const headerCells = (matrix[headerRowIndex] || []).map(normalizeHeader);
  const dateIdx = findHeaderIndex(headerCells, HEADER_ALIASES.date);
  let creditIdx = findHeaderIndex(headerCells, HEADER_ALIASES.credit);
  if (creditIdx < 0) creditIdx = findHeaderIndex(headerCells, HEADER_ALIASES.amountFallback);
  const refIdx = findHeaderIndex(headerCells, HEADER_ALIASES.ref);
  const descIdx = findHeaderIndex(headerCells, HEADER_ALIASES.description);
  const branchIdx = findHeaderIndex(headerCells, HEADER_ALIASES.branch);
  const modeIdx = findHeaderIndex(headerCells, HEADER_ALIASES.mode);

  if (dateIdx < 0 || creditIdx < 0) {
    throw new Error(
      `Header found but missing required columns. Need Value Date and Credit. Saw: ${headerCells.filter(Boolean).join(', ')}`,
    );
  }

  const parsed: ParsedRow[] = [];
  for (let i = headerRowIndex + 1; i < matrix.length; i++) {
    const row = matrix[i] || [];
    const amount = parseAmount(row[creditIdx]);
    if (!(amount > 0)) continue;

    const transaction_date = normalizeDate(row[dateIdx]);
    if (!transaction_date) continue;

    const narration = cellText(descIdx >= 0 ? row[descIdx] : '');
    const reference_number = cellText(refIdx >= 0 ? row[refIdx] : '');
    const branch_code = cellText(branchIdx >= 0 ? row[branchIdx] : '');
    const modeRaw = cellText(modeIdx >= 0 ? row[modeIdx] : '');

    parsed.push({
      transaction_date,
      amount,
      reference_number,
      narration,
      payment_mode: inferMode(narration, modeRaw),
      branch_code: branch_code || undefined,
    });
  }

  return parsed;
}

export const BankStatementUpload = () => {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const bulkMutation = useBulkImportTransactions();

  const handleDownloadTemplate = () => {
    // Match bank export shape: metadata preamble, then Value Date table
    const aoa: (string | number)[][] = [
      ['Account Number', '00000011194450660'],
      ['Account Name', 'M S CHELLAMUTHU TRUST'],
      ['Start Date', '28-Sep-26'],
      ['End Date', '03-Oct-26'],
      [],
      ['Value Date', 'Description', 'Ref No./Cheque No.', 'Branch Code', 'Credit'],
      [
        '28-09-2026',
        'BY TRANSFER-UPI/CR/627121871618/Mr R JEY/IDIB/jeyabalajij/UPI',
        'TRANSFER FROM 4897732162091',
        '1479',
        25200,
      ],
      [
        '29-09-2026',
        'BY TRANSFER-NEFT*HDFC0000001*N273262796875938*THE IRISH CAFE*',
        'TRANSFER FROM 99509044300',
        '4430',
        1600,
      ],
      [
        '29-09-2026',
        'BY TRANSFER-IMPS/P2A/N27262209157308/Mrs. SARASWATHI K/UTIB/',
        'TRANSFER FROM 509062209157',
        '1',
        15000,
      ],
      [
        '01-10-2026',
        'CASH DEPOSIT-CASH DEPOSIT SELF',
        '/',
        '10412',
        1000,
      ],
    ];

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 14 }, { wch: 70 }, { wch: 30 }, { wch: 12 }, { wch: 10 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Bank Statement');
    XLSX.writeFile(wb, 'bank_statement_template.xlsx');
    toast({
      title: 'Template downloaded',
      description: 'Matches bank format: Account details + Value Date / Credit columns.',
    });
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const wb = XLSX.read(evt.target?.result, { type: 'binary' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const parsed = parseBankStatementSheet(ws);
        setRows(parsed);
        if (parsed.length === 0) {
          toast({
            title: 'No valid credit transactions found',
            description: 'Header was detected, but no rows with Credit > 0 and a Value Date.',
            variant: 'destructive',
          });
        } else {
          toast({
            title: 'Statement parsed',
            description: `${parsed.length} credit transaction(s) ready to import.`,
          });
        }
      } catch (err) {
        toast({
          title: 'Could not parse bank statement',
          description: err instanceof Error ? err.message : 'Failed to parse file',
          variant: 'destructive',
        });
      } finally {
        if (fileRef.current) fileRef.current.value = '';
      }
    };
    reader.readAsBinaryString(file);
  };

  const handleImport = () => {
    if (rows.length === 0) return;
    bulkMutation.mutate(rows, {
      onSuccess: () => {
        setOpen(false);
        setRows([]);
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setRows([]); }}>
      <DialogTrigger asChild>
        <Button variant="outline"><Upload className="h-4 w-4 mr-2" />Upload Statement</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import Bank Statement</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="border-2 border-dashed rounded-lg p-6 text-center">
            <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={handleFile} />
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4 mr-2" />Select CSV / Excel File
            </Button>
            <Button variant="ghost" size="sm" className="mt-2" onClick={handleDownloadTemplate}>
              <Download className="h-4 w-4 mr-1" />Download Sample Template
            </Button>
            <p className="text-xs text-muted-foreground mt-2">
              Accepts bank exports with Account Number / Account Name above the table.
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Transaction columns: Value Date, Description, Ref No./Cheque No., Branch Code, Credit
            </p>
          </div>

          {rows.length > 0 && (
            <>
              <p className="text-sm font-medium">{rows.length} transactions found</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Reference</TableHead>
                    <TableHead>Narration</TableHead>
                    <TableHead>Mode</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.slice(0, 10).map((r, i) => (
                    <TableRow key={i}>
                      <TableCell>{r.transaction_date}</TableCell>
                      <TableCell>₹{r.amount.toLocaleString('en-IN')}</TableCell>
                      <TableCell className="max-w-[100px] truncate">{r.reference_number}</TableCell>
                      <TableCell className="max-w-[150px] truncate">{r.narration}</TableCell>
                      <TableCell>{r.payment_mode}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {rows.length > 10 && <p className="text-xs text-muted-foreground">...and {rows.length - 10} more</p>}
              <Button className="w-full" onClick={handleImport} disabled={bulkMutation.isPending}>
                {bulkMutation.isPending ? 'Importing...' : `Import ${rows.length} Transactions`}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
