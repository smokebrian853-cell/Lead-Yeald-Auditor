import { Actor, log } from 'apify';

const CANONICAL_FIELD_ALIASES = {
    companyName: [
        'companyname',
        'company_name',
        'company',
        'businessname',
        'business_name',
        'business',
        'organization',
        'org_name',
        'name',
    ],
    email: [
        'email',
        'email_address',
        'emailaddress',
        'work_email',
        'contact_email',
        'mail',
    ],
    phone: [
        'phone',
        'telephone',
        'tel',
        'phone_number',
        'phonenumber',
        'mobile',
        'cell',
        'whatsapp',
    ],
    website: [
        'website',
        'url',
        'web',
        'web_url',
        'homepage',
        'domain',
        'site',
    ],
    contactName: [
        'contactname',
        'contact_name',
        'full_name',
        'fullname',
        'person_name',
        'contact',
        'owner',
    ],
    country: [
        'country',
        'country_code',
        'countrycode',
        'nation',
    ],
    city: [
        'city',
        'town',
        'locality',
        'municipality',
    ],
    address: [
        'address',
        'street_address',
        'street',
        'location',
    ],
    industry: [
        'industry',
        'sector',
        'category',
        'niche',
    ],
};

const SCORED_FIELDS = [
    'companyName',
    'email',
    'phone',
    'website',
    'contactName',
    'country',
    'city',
    'industry',
];

function isPlainObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanString(value) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        return String(value).trim();
    }
    return '';
}

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&')
        .replaceAll('<', '<')
        .replaceAll('>', '>')
        .replaceAll('"', '"')
        .replaceAll("'", ''');
}

function roundTo(num, decimals = 2) {
    if (!Number.isFinite(num)) return 0;
    const factor = 10 ** decimals;
    return Math.round(num * factor) / factor;
}

function safePercentage(numerator, denominator) {
    if (!denominator || denominator <= 0) return 0;
    return roundTo((numerator / denominator) * 100, 2);
}

/**
 * Parses a CSV string into an array of row objects without external libraries.
 * Handles quoted fields, escaped quotes (""), commas inside quotes, and CRLF/LF newlines.
 */
function parseCsvText(csvText) {
    const trimmed = csvText.trim();
    if (!trimmed) return [];

    const rows = [];
    let currentRow = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < trimmed.length; i++) {
        const char = trimmed[i];
        const nextChar = trimmed[i + 1];

        if (inQuotes) {
            if (char === '"' && nextChar === '"') {
                currentField += '"';
                i++;
            } else if (char === '"') {
                inQuotes = false;
            } else {
                currentField += char;
            }
        } else if (char === '"') {
            inQuotes = true;
        } else if (char === ',') {
            currentRow.push(currentField.trim());
            currentField = '';
        } else if (char === '\r' && nextChar === '\n') {
            currentRow.push(currentField.trim());
            rows.push(currentRow);
            currentRow = [];
            currentField = '';
            i++;
        } else if (char === '\n' || char === '\r') {
            currentRow.push(currentField.trim());
            rows.push(currentRow);
            currentRow = [];
            currentField = '';
        } else {
            currentField += char;
        }
    }

    if (currentField.length > 0 || currentRow.length > 0) {
        currentRow.push(currentField.trim());
        rows.push(currentRow);
    }

    const nonEmptyRows = rows.filter((r) => r.some((cell) => cell !== ''));
    if (nonEmptyRows.length < 2) {
        throw new Error('CSV input must include a header row and at least one data row.');
    }

    const headers = nonEmptyRows[0].map((h, idx) => h || `column_${idx + 1}`);
    const records = [];

    for (let r = 1; r < nonEmptyRows.length; r++) {
        const row = nonEmptyRows[r];
        const record = {};
        for (let c = 0; c < headers.length; c++) {
            record[headers[c]] = row[c] ?? '';
        }
        records.push(record);
    }

    return records;
}

/**
 * Validates and normalizes Actor input.
 */
function validateAndNormalizeInput(rawInput) {
    const input = isPlainObject(rawInput) ? rawInput : {};

    const datasetId = cleanString(input.datasetId);
    const csvText = typeof input.csvText === 'string' ? input.csvText : '';
    const hasRecordsArray = Array.isArray(input.records);
    const records = hasRecordsArray ? input.records : [];

    if (input.records !== undefined && !Array.isArray(input.records)) {
        throw new Error('Input "records" must be an array of objects when provided.');
    }

    if (hasRecordsArray) {
        for (let i = 0; i < records.length; i++) {
            if (!isPlainObject(records[i])) {
                throw new Error(`Input "records[${i}]" must be a JSON object.`);
            }
        }
    }

    if (input.csvText !== undefined && typeof input.csvText !== 'string') {
        throw new Error('Input "csvText" must be a string when provided.');
    }

    let campaignSpendUsd = null;
    if (input.campaignSpendUsd !== undefined && input.campaignSpendUsd !== null && input.campaignSpendUsd !== '') {
        const parsedSpend = Number(input.campaignSpendUsd);
        if (!Number.isFinite(parsedSpend) || parsedSpend < 0) {
            throw new Error('Input "campaignSpendUsd" must be a non-negative number.');
        }
        campaignSpendUsd = parsedSpend;
    }

    let minCompletenessThreshold = 75;
    if (input.minCompletenessThreshold !== undefined && input.minCompletenessThreshold !== null && input.minCompletenessThreshold !== '') {
        const parsedThreshold = Number(input.minCompletenessThreshold);
        if (!Number.isFinite(parsedThreshold) || parsedThreshold < 0 || parsedThreshold > 100) {
            throw new Error('Input "minCompletenessThreshold" must be a number between 0 and 100.');
        }
        minCompletenessThreshold = parsedThreshold;
    }

    let maxRecords = null;
    if (input.maxRecords !== undefined && input.maxRecords !== null && input.maxRecords !== '') {
        const parsedMax = Number(input.maxRecords);
        if (!Number.isInteger(parsedMax) || parsedMax < 1) {
            throw new Error('Input "maxRecords" must be a positive integer when provided.');
        }
        maxRecords = parsedMax;
    }

    const validDuplicateModes = new Set(['remove', 'flag_only', 'keep_all']);
    const rawDuplicatePreference = cleanString(input.duplicatePreference) || 'remove';
    if (!validDuplicateModes.has(rawDuplicatePreference)) {
        throw new Error('Input "duplicatePreference" must be one of: "remove", "flag_only", or "keep_all".');
    }

    const rawRequired = Array.isArray(input.requiredFields)
        ? input.requiredFields
        : ['companyName', 'email'];

    const requiredFields = rawRequired
        .map((f) => cleanString(f))
        .filter((f) => f.length > 0);

    const readBatchSize = Number.isInteger(input.readBatchSize) && input.readBatchSize > 0
        ? Math.min(input.readBatchSize, 5000)
        : 500;

    const writeBatchSize = Number.isInteger(input.writeBatchSize) && input.writeBatchSize > 0
        ? Math.min(input.writeBatchSize, 2000)
        : 250;

    const cleanedDatasetName = cleanString(input.cleanedDatasetName) || 'lead-yield-cleaned';
    const rejectedDatasetName = cleanString(input.rejectedDatasetName) || 'lead-yield-rejected';
    const duplicatesDatasetName = cleanString(input.duplicatesDatasetName) || 'lead-yield-duplicates';

    const sourcesCount = [Boolean(datasetId), hasRecordsArray && records.length > 0, Boolean(csvText.trim())].filter(Boolean).length;
    if (sourcesCount === 0) {
        log.warning('No non-empty lead source provided (datasetId, records, or csvText). Proceeding with an empty dataset.');
    }

    return {
        datasetId,
        records,
        csvText,
        campaignSpendUsd,
        requiredFields,
        minCompletenessThreshold,
        maxRecords,
        duplicatePreference: rawDuplicatePreference,
        readBatchSize,
        writeBatchSize,
        cleanedDatasetName,
        rejectedDatasetName,
        duplicatesDatasetName,
    };
}

/**
 * Extracts canonical fields from a raw record without inventing values.
 */
function extractCanonicalFields(record) {
    const lowerMap = new Map();
    for (const [key, val] of Object.entries(record)) {
        lowerMap.set(key.trim().toLowerCase(), val);
    }

    const extracted = {};
    for (const [canonical, aliases] of Object.entries(CANONICAL_FIELD_ALIASES)) {
        let foundValue = '';
        for (const alias of aliases) {
            if (lowerMap.has(alias)) {
                const candidate = cleanString(lowerMap.get(alias));
                if (candidate !== '') {
                    foundValue = candidate;
                    break;
                }
            }
        }
        extracted[canonical] = foundValue;
    }

    const extraFields = {};
    const knownAliases = new Set(Object.values(CANONICAL_FIELD_ALIASES).flat());
    for (const [key, val] of Object.entries(record)) {
        if (!knownAliases.has(key.trim().toLowerCase())) {
            extraFields[key] = val;
        }
    }

    return { canonical: extracted, extraFields };
}

function normalizeCompanyName(name) {
    if (!name) return '';
    return name
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[.,/#!$%^&*;:{}=\-_`~()'"?@+\\[\]<>|]/g, ' ')
        .replace(/\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|plc|gmbh|sarl|pty)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Basic email syntax check only. Does not verify deliverability or inbox existence.
 */
function checkEmailFormat(email) {
    if (!email) {
        return {
            present: false,
            validFormat: false,
            normalized: '',
            verificationDisclaimer: 'Format check only; deliverability not verified.',
        };
    }
    const normalized = email.trim().toLowerCase();
    const validFormat = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) && !normalized.includes('..');
    return {
        present: true,
        validFormat,
        normalized: validFormat ? normalized : email.trim(),
        verificationDisclaimer: 'Format check only; deliverability not verified.',
    };
}

/**
 * Basic website URL format check and hostname extraction.
 */
function checkWebsiteFormat(website) {
    if (!website) {
        return {
            present: false,
            validFormat: false,
            normalizedUrl: '',
            domain: '',
            verificationDisclaimer: 'Format check only; site availability not verified.',
        };
    }
    const raw = website.trim();
    const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;  try { const parsed = new URL(candidate); const hostname = parsed.hostname.toLowerCase().replace(/^www\./, ''); const validProtocol = parsed.protocol === 'http:' \vert{}\vert{} parsed.protocol === 'https:'; const validDomain = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(hostname);  if (!validProtocol \vert{}\vert{} !validDomain) { return { present: true, validFormat: false, normalizedUrl: raw, domain: '', verificationDisclaimer: 'Format check only; site availability not verified.', }; }  return { present: true, validFormat: true, normalizedUrl: parsed.toString(), domain: hostname, verificationDisclaimer: 'Format check only; site availability not verified.', }; } catch { return { present: true, validFormat: false, normalizedUrl: raw, domain: '', verificationDisclaimer: 'Format check only; site availability not verified.', }; } }  /** * Basic phone format check only. Never claims number is active or reachable. */ function checkPhoneFormat(phone) { if (!phone) { return { present: false, validFormat: false, digits: '', verificationDisclaimer: 'Format check only; active line status not verified.', }; } const trimmed = phone.trim(); const allowedChars = /^[+]?[\d\s().-]{6,25}$/; const digits = trimmed.replace(/\D/g, ''); const validFormat = allowedChars.test(trimmed) && digits.length >= 7 && digits.length <= 15;  return { present: true, validFormat, digits, verificationDisclaimer: 'Format check only; active line status not verified.', }; }  function buildDuplicateKey(canonical, emailCheck, websiteCheck, phoneCheck) { const normCompany = normalizeCompanyName(canonical.companyName); const domain = websiteCheck.domain \vert{}\vert{} (emailCheck.validFormat ? emailCheck.normalized.split('@')[1] : ''); const emailKey = emailCheck.validFormat ? emailCheck.normalized : ''; const phoneKey = phoneCheck.validFormat && phoneCheck.digits.length >= 7 ? phoneCheck.digits.slice(-9) : '';  if (normCompany && domain) return `company_domain:${normCompany}|${domain}`; if (emailKey) return `email:${emailKey}`;
    if (normCompany && phoneKey) return `company_phone:${normCompany}\vert{}${phoneKey}`;
    if (normCompany) return `company:${normCompany}`; if (phoneKey) return `phone:${phoneKey}`;
    return null;
}

function resolveFieldValue(fieldName, canonical, rawRecord) {
    const target = fieldName.trim().toLowerCase();
    for (const [canonKey, aliases] of Object.entries(CANONICAL_FIELD_ALIASES)) {
        if (canonKey.toLowerCase() === target || aliases.includes(target)) {
            return canonical[canonKey] ?? '';
        }
    }
    for (const [key, val] of Object.entries(rawRecord)) {
        if (key.trim().toLowerCase() === target) {
            return cleanString(val);
        }
    }
    return '';
}

function auditRecord(rawRecord, index, config, seenKeys) {
    const { canonical, extraFields } = extractCanonicalFields(rawRecord);

    const emailCheck = checkEmailFormat(canonical.email);
    const websiteCheck = checkWebsiteFormat(canonical.website);
    const phoneCheck = checkPhoneFormat(canonical.phone);

    const missing = {
        companyName: !canonical.companyName,
        contactName: !canonical.contactName,
        email: !emailCheck.present,
        phone: !phoneCheck.present,
        website: !websiteCheck.present,
    };

    const hasAnyContact = Boolean(canonical.email || canonical.phone || canonical.website);

    let populatedCount = 0;
    for (const field of SCORED_FIELDS) {
        const val = canonical[field];
        if (!val) continue;
        if (field === 'email' && !emailCheck.validFormat) continue;
        if (field === 'website' && !websiteCheck.validFormat) continue;
        if (field === 'phone' && !phoneCheck.validFormat) continue;
        populatedCount++;
    }

    const completenessScore = safePercentage(populatedCount, SCORED_FIELDS.length);
    const isComplete = completenessScore >= config.minCompletenessThreshold;

    const dupKey = buildDuplicateKey(canonical, emailCheck, websiteCheck, phoneCheck);
    let isDuplicate = false;
    let matchedKey = null;

    if (dupKey) {
        if (seenKeys.has(dupKey)) {
            isDuplicate = true;
            matchedKey = dupKey;
        } else {
            seenKeys.add(dupKey);
        }
    }

    const rejectionReasons = [];

    if (isDuplicate && config.duplicatePreference === 'remove') {
        rejectionReasons.push(`Duplicate lead removed (matched key: ${matchedKey})`);
    }

    if (!hasAnyContact) {
        rejectionReasons.push('Missing all contact channels (email, phone, and website)');
    }

    if (emailCheck.present && !emailCheck.validFormat) {
        rejectionReasons.push(`Invalid email format: "${canonical.email}"`);
    }

    if (websiteCheck.present && !websiteCheck.validFormat) {
        rejectionReasons.push(`Invalid website URL format: "${canonical.website}"`);
    }

    if (phoneCheck.present && !phoneCheck.validFormat) {
        rejectionReasons.push(`Invalid phone format: "${canonical.phone}"`);
    }

    for (const reqField of config.requiredFields) {
        const val = resolveFieldValue(reqField, canonical, rawRecord);
        if (!val) {
            rejectionReasons.push(`Missing required field: "${reqField}"`);
        } else if (reqField.toLowerCase() === 'email' && !emailCheck.validFormat) {
            rejectionReasons.push(`Required field "email" has invalid format: "${canonical.email}"`);
        } else if (reqField.toLowerCase() === 'website' && !websiteCheck.validFormat) {
            rejectionReasons.push(`Required field "website" has invalid format: "${canonical.website}"`);
        } else if (reqField.toLowerCase() === 'phone' && !phoneCheck.validFormat) {
            rejectionReasons.push(`Required field "phone" has invalid format: "${canonical.phone}"`);
        }
    }

    const uniqueReasons = [...new Set(rejectionReasons)];
    const isUsable = uniqueReasons.length === 0;

    return {
        canonical,
        extraFields,
        missing,
        completenessScore,
        isComplete,
        isDuplicate,
        matchedKey,
        isUsable,
        rejectionReasons: uniqueReasons,
        formatChecks: {
            email: emailCheck,
            website: websiteCheck,
            phone: phoneCheck,
        },
    };
}

function buildHtmlReport(report) {
    const {
        generatedAt,
        duplicatePreference,
        requiredFields,
        minCompletenessThreshold,
        metrics,
        costIntelligence,
        rejectionReasonsSummary,
        duplicateSampleRecords,
    } = report;

    const reasonRows = Object.entries(rejectionReasonsSummary).length > 0
        ? Object.entries(rejectionReasonsSummary)
            .sort((a, b) => b[1] - a[1])
            .map(([reason, count]) => `
                <tr>
                    <td>${escapeHtml(reason)}</td>
                    <td class="num">${count}</td>
                </tr>`)
            .join('')
        : `<tr><td colspan="2" class="muted">No rejected leads in this run.</td></tr>`;

    const dupRows = duplicateSampleRecords.length > 0
        ? duplicateSampleRecords.map((dup) => `
            <tr>
                <td>${escapeHtml(dup.companyName || '(Unnamed)')}</td>
                <td>${escapeHtml(dup.matchedKey || '')}</td>
                <td>${escapeHtml(dup.email || '')}</td>
                <td>${escapeHtml(dup.website || '')}</td>
            </tr>`)
            .join('')
        : `<tr><td colspan="4" class="muted">No duplicate records detected.</td></tr>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Lead Yield Auditor — BI Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 32px; background: #f4f6f8; color: #1b1f24; }
    .wrap { max-width: 1060px; margin: 0 auto; background: #fff; border: 1px solid #d8dee4; border-radius: 10px; padding: 28px 32px; }
    h1 { margin: 0 0 6px; font-size: 24px; }
    .submeta { color: #57606a; font-size: 13px; margin-bottom: 24px; }
    h2 { margin: 28px 0 12px; font-size: 17px; border-bottom: 1px solid #e5e9ef; padding-bottom: 6px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px; }
    .card { border: 1px solid #d
