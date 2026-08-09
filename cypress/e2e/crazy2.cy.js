describe('Custom Rooftop Visualisation Script for Dynamic Monthly Data', () => {

    let error = [];
    let extractedResults = [];
    let noResultAlert = false;

    // Helper function to find 1 month using STANDARD_MONTH_ORDER sequence.
    // Uses actual data for the first month where consumption > 0 & bill > 0.
    // If both or 1 values in all months are 0, uses dummy data (consumption: 100, bill: 900).
    const STANDARD_MONTH_ORDER = [
        'april', 'may', 'june', 'july', 'august', 'september', 'october',
        'november', 'december', 'january', 'february', 'march'
    ];

    function getValidMonthData(monthlyConsumption) {
        const defaultConsumption = 100;
        const defaultBill = 900;

        if (!monthlyConsumption || typeof monthlyConsumption !== 'object') {
            return { month: 'April', consumption: defaultConsumption, bill: defaultBill };
        }

        const availableKeys = Object.keys(monthlyConsumption);
        if (availableKeys.length === 0) {
            return { month: 'April', consumption: defaultConsumption, bill: defaultBill };
        }

        let searchOrder = [];
        for (const m of STANDARD_MONTH_ORDER) {
            if (m in monthlyConsumption) {
                searchOrder.push(m);
            }
        }
        for (const k of availableKeys) {
            if (!searchOrder.includes(k)) {
                searchOrder.push(k);
            }
        }
        if (searchOrder.length === 0) {
            searchOrder = availableKeys;
        }

        // 1. Check sequentially in STANDARD_MONTH_ORDER for first month with consumption > 0 and bill > 0
        for (const monthKey of searchOrder) {
            const data = monthlyConsumption[monthKey];
            const consumption = Number(data?.consumption) || 0;
            const bill = Number(data?.bill) || 0;

            if (consumption > 0 && bill > 0) {
                const formattedMonth = monthKey.charAt(0).toUpperCase() + monthKey.slice(1).toLowerCase();
                return { month: formattedMonth, consumption, bill };
            }
        }

        // 2. Fallback if both or 1 values in all months are 0: use dummy values (100 and 900)
        const fallbackMonthRaw = searchOrder[0] || 'april';
        const fallbackMonth = fallbackMonthRaw.charAt(0).toUpperCase() + fallbackMonthRaw.slice(1).toLowerCase();
        return { month: fallbackMonth, consumption: defaultConsumption, bill: defaultBill };
    }

    beforeEach(() => {
        noResultAlert = false;

        cy.on('window:alert', (txt) => {
            if (txt.includes('No results found')) {
                noResultAlert = true;
            }
        });

        cy.visit('/#/rooftop-visualisation');
    });

    it('Process all consumers using dynamic monthly data and extract results', () => {

        // ---------- PRE-LOAD EXISTING SUCCESS RESULTS & ERRORS ----------
        cy.readFile('cypress/data/solar_results.json', { failOnNonExist: false }).then((existingResults) => {
            if (existingResults && Array.isArray(existingResults)) {
                extractedResults = existingResults;
                cy.log(`📋 Loaded ${extractedResults.length} existing success records from solar_results.json`);
            }
        });

        cy.readFile('cypress/data/output_errors.json', { failOnNonExist: false }).then((existingErrorObj) => {
            if (existingErrorObj && existingErrorObj.error && Array.isArray(existingErrorObj.error)) {
                error = existingErrorObj.error;
                cy.log(`📋 Loaded ${error.length} existing error records from output_errors.json`);
            }
        });

        // ---------- LOAD JSON FIXTURE / DATA ----------
cy.fixture('file1.json').then((data) => {
                const totalItems = data.length;

            data.forEach((item, index) => {

                // Check prior execution before starting each consumer
                cy.then(() => {
                    const consumerStr = item.ConsumerNumber ? item.ConsumerNumber.toString() : '';
                    const snoStr = item.Sno ? item.Sno.toString() : '';

                    const isProcessedInResults = extractedResults.some((res) =>
                        (res.consumer && res.consumer.toString() === consumerStr) ||
                        (res.Sno && snoStr !== '' && res.Sno.toString() === snoStr)
                    );

                    const isProcessedInErrors = error.some((err) =>
                        (err.consumer && err.consumer.toString() === consumerStr) ||
                        (err.Sno && snoStr !== '' && err.Sno.toString() === snoStr)
                    );

                    if (isProcessedInResults || isProcessedInErrors) {
                        cy.log(`⏭️ Skipping ${index + 1}/${totalItems}: Consumer ${consumerStr} (Sno ${snoStr}) — Already processed in previous run!`);
                        return;
                    }

                    cy.log(`Processing ${index + 1}/${totalItems}: ${item.ConsumerNumber}`);

                    // ---------- SELECT STATE ----------
                    cy.get('p-dropdown[formcontrolname="state"]')
                        .click();

                    cy.contains('.p-dropdown-item', new RegExp(`^${item.State}$`, 'i'))
                        .click();

                    cy.wait(1000);

                    // ---------- SELECT DISTRICT ----------
                    cy.get('p-dropdown[formcontrolname="district"]')
                        .click();

                    cy.contains('.p-dropdown-item', new RegExp(`^${item.District}$`, 'i'))
                        .click();

                    cy.wait(1000);

                    // ---------- SELECT DISCOM ----------
                    cy.get('p-dropdown[formcontrolname="discom"]')
                        .click();

                    cy.get('body').then(($body) => {

                        if ($body.text().includes('No results found')) {

                            error.push({
                                Sno: item.Sno || (index + 1).toString(),
                                consumer: item.ConsumerNumber,
                                error: "No discom found"
                            });

                            cy.writeFile("cypress/data/output_errors.json", { error });
                            cy.log(`❌ No discom found for ${item.ConsumerNumber}`);
                            return;
                        }

                        cy.contains('.p-dropdown-item', new RegExp(item.DISCOM, 'i'))
                            .click({ force: true });
                    });

                    // ---------- FILL MAIN FORM ----------
                    cy.get('input[formcontrolname="consumerNo"]')
                        .clear()
                        .type(item.ConsumerNumber.toString());

                    cy.get('input[formcontrolname="sanctionLoad"]')
                        .clear()
                        .type(item.SanctionedLoad.toString());

                    cy.get('input[formcontrolname="latitude"]')
                        .clear()
                        .type(item.Latitude.toString());

                    cy.get('input[formcontrolname="longitude"]')
                        .clear()
                        .type(item.Longitude.toString());

                    cy.contains('button.p-button', 'Find my Rooftop').click();

                    cy.wait(2000);

                    cy.then(() => {

                        if (noResultAlert) {

                            error.push({
                                Sno: item.Sno || (index + 1).toString(),
                                consumer: item.ConsumerNumber,
                                error: "No results found"
                            });

                            cy.writeFile("cypress/data/output_errors.json", { error });
                            noResultAlert = false;

                            cy.contains('button', 'Back to Application')
                                .click({ force: true });

                            return;
                        }

                        // Optional pause to inspect map / rooftop selection if manual confirmation is needed
                        cy.pause();

                        // ---------- ENTER MONTHLY DATA VIA "Add Electricity Consumption" MODAL (IF PRESENT) ----------
                        cy.get('body').then(($body) => {
                            const hasConsumptionBtn = $body.find('button:contains("Add Electricity Consumption")').length > 0 ||
                                                      $body.text().includes('Add Electricity Consumption');

                            if (hasConsumptionBtn) {
                                cy.log(`➕ 'Add Electricity Consumption' button found. Opening modal...`);
                                cy.contains('button', 'Add Electricity Consumption').click({ force: true });
                                cy.wait(800);

                                // Dynamically extract valid month data
                                const { month: selectedMonth, consumption: selectedConsumption, bill: selectedBill } = getValidMonthData(item.MonthlyConsumption);

                                cy.log(`📅 Entering ${selectedMonth} Data: Consumption=${selectedConsumption} kWh, Bill=₹${selectedBill}`);

                                // Type selected month into month input inside modal
                                cy.get('ngb-modal-window').within(() => {
                                    cy.get('input').eq(0)
                                        .clear({ force: true })
                                        .type(selectedMonth, { force: true });
                                    cy.wait(400);
                                });

                                // Handle month dropdown option selection dynamically
                                cy.get('body').then(($b) => {
                                    const monthRegex = new RegExp(`^${selectedMonth}$`, 'i');
                                    if ($b.find('ngb-typeahead-window').length > 0) {
                                        cy.get('ngb-typeahead-window')
                                            .contains('button, .dropdown-item', monthRegex)
                                            .click({ force: true });
                                    } else if ($b.find('[class*="dropdown-item"]').length > 0) {
                                        cy.get('[class*="dropdown-item"]')
                                            .contains(monthRegex)
                                            .click({ force: true });
                                    } else if ($b.find('mat-option').length > 0) {
                                        cy.get('mat-option')
                                            .contains(monthRegex)
                                            .click({ force: true });
                                    } else {
                                        cy.get('ngb-modal-window select').then(($sel) => {
                                            if ($sel.length > 0) {
                                                cy.wrap($sel).select(selectedMonth, { force: true });
                                            }
                                        });
                                    }
                                });

                                cy.wait(400);

                                // Fill consumption and bill into modal inputs & save
                                cy.get('ngb-modal-window').within(() => {
                                    cy.get('input').eq(0)
                                        .clear({ force: true })
                                        .type(selectedConsumption.toString(), { force: true });

                                    cy.get('input').eq(1)
                                        .clear({ force: true })
                                        .type(selectedBill.toString(), { force: true });

                                    cy.wait(300);

                                    cy.contains('button', 'Save').click({ force: true });
                                });

                                cy.wait(800);

                                // Submit electricity consumption form
                                cy.contains('button', 'Submit').click({ force: true });
                                cy.wait(1000);
                            } else {
                                cy.log(`ℹ️ 'Add Electricity Consumption' button not present — moving to next step directly!`);
                            }
                        });

                        // Optional pause before result extraction
                        cy.pause();

                        // ---------- EXTRACT SOLAR RESULTS ----------
                        const extractRowValue = (labelText) =>
                            cy.contains("td, th, .p-datatable-column, [class*='col']", labelText).then(($label) => {
                                const $row = $label.closest("tr");
                                if ($row.length) {
                                    return $row.find("td").last().text().trim();
                                }
                                return $label.next().text().trim();
                            });

                        extractRowValue("Proposed Solar Rooftop System Capacity").then((capacity) => {
                            cy.log(`📦 Proposed Solar Capacity: ${capacity}`);

                            extractRowValue("Capacity Utilization Factor (CUF)").then((cuf) => {
                                cy.log(`⚡ CUF: ${cuf}`);

                                extractRowValue("Estimated Payback Period").then((payback) => {
                                    cy.log(`⏱️ Estimated Payback Period: ${payback}`);

                                    const cleanCapacity = (capacity || '').replace(/kWp/i, '').trim();
                                    const cleanCuf = (cuf || '').replace(/%/i, '').trim();
                                    const validCapacity = parseFloat(cleanCapacity) || 0;
                                    const validCuf = parseFloat(cleanCuf) || 0;
                                    const isPaybackNa = (payback || '').toLowerCase().includes('n/a');
                                    const isZeroCapacity = validCapacity === 0 || isNaN(validCapacity);

                                    const isErrorCase = isZeroCapacity || isPaybackNa;

                                    const remarks = [];
                                    if (isZeroCapacity) remarks.push("Proposed Capacity = 0kWp");
                                    if (isPaybackNa) remarks.push("Payback Period = n/a");
                                    if (validCuf < 16) remarks.push("CUF < 16%");
                                    const remark = remarks.length > 0 ? remarks.join(" | ") : "";

                                    extractedResults.push({
                                        Sno: item.Sno || (index + 1).toString(),
                                        consumer: item.ConsumerNumber,
                                        proposedSolarCapacity: capacity,
                                        capacityUtilizationFactor: cuf,
                                        estimatedPaybackPeriod: payback,
                                        remark,
                                    });

                                    if (isErrorCase) {
                                        let errorDetail = [];
                                        if (isZeroCapacity) errorDetail.push(`Invalid/Zero Solar Capacity: "${capacity}"`);
                                        if (isPaybackNa) errorDetail.push(`Payback Period is N/A: "${payback}"`);

                                        error.push({
                                            Sno: item.Sno || (index + 1).toString(),
                                            consumer: item.ConsumerNumber,
                                            error: errorDetail.join(" | ")
                                        });
                                    }

                                    // ---------- WRITE SUCCESS & ERROR JSON IMMEDIATELY BEFORE DOWNLOAD CHECK ----------
                                    cy.writeFile("cypress/data/solar_results.json", extractedResults);
                                    cy.writeFile("cypress/data/output_errors.json", { error });
                                    cy.log(`💾 JSON files updated before download evaluation — Total results: ${extractedResults.length}, Total errors: ${error.length}`);

                                    // If error case (capacity 0 or payback n/a), SKIP printout & download
                                    if (isErrorCase) {
                                        cy.log(`⚠️ Output error detected for ${item.ConsumerNumber} (Capacity: "${capacity}", Payback: "${payback}"). Skipping PDF download.`);
                                        cy.contains('button, a', 'Back to Application').click({ force: true });
                                        cy.wait(1500);
                                        return;
                                    }

                                    // ---------- POST-SUBMIT: COPY TO OS CLIPBOARD & MANUAL SAVE PAUSE ----------

                                    const consumerStr = item.ConsumerNumber.toString();

                                    // 1. Copy Consumer Number directly to Windows OS System Clipboard via PowerShell & DOM
                                    cy.exec(`powershell -command "Set-Clipboard -Value '${consumerStr}'"`, { failOnNonZeroExit: false });

                                    cy.window().then((win) => {
                                        try {
                                            const el = win.document.createElement('textarea');
                                            el.value = consumerStr;
                                            win.document.body.appendChild(el);
                                            el.select();
                                            win.document.execCommand('copy');
                                            win.document.body.removeChild(el);
                                        } catch (e) { }
                                        if (win.navigator && win.navigator.clipboard && win.navigator.clipboard.writeText) {
                                            win.navigator.clipboard.writeText(consumerStr).catch(() => { });
                                        }
                                    });

                                    cy.log(`📋 Copied Consumer Number to OS Clipboard: ${consumerStr}`);

                                    // 2. Navigate to final report/download page by clicking "Download Report" or "Next"
                                    cy.get('body').then(($body) => {
                                        if ($body.find('button:contains("Download Report")').length > 0) {
                                            cy.contains('button', 'Download Report').click({ force: true });
                                        } else if ($body.find('button:contains("Next")').length > 0) {
                                            cy.contains('button', 'Next').click({ force: true });
                                        }
                                    });

                                    cy.wait(1500);

                                    // 3. Click Download button to open native print/save dialog
                                    cy.get('body').then(($body) => {
                                        if ($body.find('button:contains("Download"), a:contains("Download"), .btn:contains("Download")').length > 0) {
                                            cy.contains('button, a, .btn', 'Download').click({ force: true });
                                        }
                                    });

                                    // 4. Pause execution: Paste (Ctrl+V) filename into Save As dialog, click Save, then click Resume in Cypress
                                    cy.pause();

                                    // 5. Return to search for next consumer ID
                                    cy.contains('button, a', 'Back to Application').click({ force: true });
                                    cy.wait(1500);

                                }); // end extract Payback Period
                            }); // end extract CUF
                        }); // end extract Capacity

                    }); // end inner cy.then (form handling)

                }); // end outer cy.then (skip check)

            }); // end data.forEach

            // Final write summary log
            cy.then(() => {
                if (error.length > 0) {
                    cy.writeFile("cypress/data/output_errors.json", { error });
                }
                cy.log(`🏁 Finished processing — ${extractedResults.length} total results, ${error.length} total errors.`);
            });

        }); // end cy.fixture

    });

});
