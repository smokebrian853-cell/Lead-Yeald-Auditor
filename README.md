# Lead Yield Auditor

**Lead Yield Auditor** is an Apify Actor built with **Node.js 22**, **JavaScript ES modules**, and **Apify SDK 3.x** that audits existing business lead datasets and delivers actionable business intelligence on lead usability, data hygiene, duplicate rates, and cost per usable lead.

## Features

- **Multiple Input Sources**: Audit leads from an existing Apify `datasetId`, a JSON `records` array, or `csvText`.
- **Configurable Business Rules**: Customize `requiredFields`, `minCompletenessThreshold`, `maxRecords`, `duplicatePreference` (`remove`, `flag_only`, `keep_all`), and `campaignSpendUsd`.
- **Low-Memory Batch & Paginated Processing**: Reads Apify datasets in paginated slices (`readBatchSize`) and flushes output records in batches (`writeBatchSize`).
- **Format-Only Contact Checks**: Validates basic email, phone, and website syntax without claiming inbox deliverability or active phone lines, and never fabricates missing fields.
- **Complete BI Outputs**:
  - **Default Dataset**: Run summary with core metrics, cost intelligence, duplicate report, and rejection reasons summary.
  - **Cleaned Dataset** (`lead-yield-cleaned` by default): Usable leads with canonical fields, completeness scores, and format check details.
  - **Rejected Dataset** (`lead-yield-rejected` by default): Rejected records with explicit `rejectionReasons`.
  - **Duplicates Dataset** (`lead-yield-duplicates` by default): Detected duplicate records with matched keys.
  - **Default Key-Value Store (`REPORT.html`)**: Self-contained HTML business intelligence report.

## Sample Test Case & Verified Math

Consider a run with:
- `campaignSpendUsd`: `40`
- `requiredFields`: `["companyName", "email"]`
- `minCompletenessThreshold`: `75`
- `duplicatePreference`: `"remove"`

And **5 records**:
1. **Complete Lead**: `{"companyName": "Summit Freight Co", "contactName": "Alex Rivera", "email": "alex@summitfreight.example", "phone": "+1 555 234 5678", "website": "https://summitfreight.example", "country": "US", "city": "Denver", "industry": "Logistics"}` -> `8/8` scored fields (`100%` completeness), unique, usable.
2. **Missing Contact Info**: `{"companyName": "Cedar Creek Mill", "email": "", "phone": "", "website": "", "country": "US"}` -> `2/8` (`25%` completeness), missing required `email` and all contact channels -> Rejected.
3. **Duplicate Business**: `{"companyName": "Summit Freight", "contactName": "Alex Rivera", "email": "alex@summitfreight.example", "phone": "+1 555 234 5678", "website": "https://summitfreight.example"}` -> Matches duplicate key `company_domain:summit freight|summitfreight.example` -> Rejected under `"remove"` mode and not double-counted as usable.
4. **Invalid Email Format**: `{"companyName": "Clearwater Dental", "email": "invalid-email", "phone": "+1 555 888 1212", "website": "https://clearwaterdental.example"}` -> Invalid email format -> Rejected.
5. **Incomplete Record**: `{"companyName": "Brightline Print", "email": "hello@brightlineprint.example"}` -> `2/8` (`25%` completeness < `75%` threshold), has required `companyName` and valid-format `email` -> Usable, incomplete (`isComplete: false`, `isUsable: true`).

### Verified Output Calculations

- **Total records**: `5`
- **Unique records**: `4`
- **Duplicate count**: `1` (`20%`)
- **Missing field counts**: `companyName: 0`, `contactName: 3`, `email: 1`, `phone: 2`, `website: 2`
- **Complete records**: `1` (`>= 75%` completeness)
- **Incomplete records**: `4` (`< 75%` completeness)
- **Data completeness percentage**: `(100 + 25 + 62.5 + 37.5 + 25) / 5 = 250 / 5 = 50%`
- **Usable lead count**: `2` (Records #1 and #5)
- **Rejected lead count**: `3` (Records #2, #3, and #4)
- **Usable lead percentage**: `40%` (`2 / 5 * 100`)
- **Cost per usable lead**: `$40 / 2 = $20.00`

## Deploying to Apify via GitHub

1. Push all 7 files (`main.js`, `package.json`, `Dockerfile`, `README.md`, `.gitignore`, `.actor/actor.json`, `.actor/input_schema.json`) to a GitHub repository.
2. Open **Apify Console** -> **Actors** -> **Link GitHub repository**.
3. Select the repository and branch, verify the Dockerfile path (`Dockerfile`), and build the Actor.
4. Run the Actor with your input source (`datasetId`, `records`, or `csvText`) and inspect the default dataset, cleaned/rejected/duplicates datasets, and `REPORT.html` in the key-value store.
