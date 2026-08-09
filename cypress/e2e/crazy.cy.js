describe('Custom Rooftop Visualisation Script for January Data Only', () => {

    let error = [];
    let extractedResults = [];
    let noResultAlert = false;

    // Helper functions for fallback values
    const safeConsumption = (val) => (!val || val === 0 ? 2 : val);
    const safeBill = (val) => (!val || val === 0 ? 2 : val);

    beforeEach(() => {
        noResultAlert = false;

        cy.on('window:alert', (txt) => {
            if (txt.includes('No results found')) {
                noResultAlert = true;
            }
        });

        cy.visit('/#/rooftop-visualisation');
    });

    it('Process all consumers using January data only and extract results', () => {

        // ---------- LOAD JSON FIXTURE ----------
        cy.fixture('file1.json').then((data) => {
            const totalItems = data.length;

            data.forEach((item, index) => {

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
                            consumer: item.ConsumerNumber,
                            error: "No discom found"
                        });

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
                            consumer: item.ConsumerNumber,
                            error: "No results found"
                        });

                        noResultAlert = false;

                        cy.contains('button', 'Back to Application')
                            .click({ force: true });

                        return;
                    }

                    // Optional pause to inspect map / rooftop selection if manual confirmation is needed
                    cy.pause();

                    // ---------- ENTER JANUARY DATA VIA "Add Electricity Consumption" MODAL ----------
                    cy.contains('button', 'Add Electricity Consumption').click({ force: true });
                    cy.wait(800);

                    // Extract January data specifically
                    const janData = item.MonthlyConsumption?.january || { consumption: 2, bill: 2 };
                    const januaryConsumption = safeConsumption(janData.consumption);
                    const januaryBill = safeBill(janData.bill);

                    cy.log(`📅 Entering January Data: Consumption=${januaryConsumption} kWh, Bill=₹${januaryBill}`);

                    // Type "January" into month input inside modal
                    cy.get('ngb-modal-window').within(() => {
                        cy.get('input').eq(0)
                            .clear({ force: true })
                            .type('January', { force: true });
                        cy.wait(400);
                    });

                    // Handle month dropdown option selection dynamically
                    cy.get('body').then(($body) => {
                        if ($body.find('ngb-typeahead-window').length > 0) {
                            cy.get('ngb-typeahead-window')
                                .contains('button, .dropdown-item', 'January')
                                .click({ force: true });
                        } else if ($body.find('[class*="dropdown-item"]').length > 0) {
                            cy.get('[class*="dropdown-item"]')
                                .contains('January')
                                .click({ force: true });
                        } else if ($body.find('mat-option').length > 0) {
                            cy.get('mat-option')
                                .contains('January')
                                .click({ force: true });
                        } else {
                            cy.get('ngb-modal-window select').then(($sel) => {
                                if ($sel.length > 0) {
                                    cy.wrap($sel).select('January', { force: true });
                                }
                            });
                        }
                    });

                    cy.wait(400);

                    // Fill January consumption and bill into modal inputs & save
                    cy.get('ngb-modal-window').within(() => {
                        cy.get('input').eq(0)
                            .clear({ force: true })
                            .type(januaryConsumption.toString(), { force: true });

                        cy.get('input').eq(1)
                            .clear({ force: true })
                            .type(januaryBill.toString(), { force: true });

                        cy.wait(300);

                        cy.contains('button', 'Save').click({ force: true });
                    });

                    cy.wait(800);

                    // Submit electricity consumption form
                    cy.contains('button', 'Submit').click({ force: true });
                    cy.wait(1000);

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

                            const capacityNum = parseFloat(capacity) || 0;
                            const cufNum = parseFloat(cuf) || 0;

                            const remarks = [];
                            if (capacityNum === 0) remarks.push("Proposed Capacity = 0kWp");
                            if (cufNum < 16) remarks.push("CUF < 16%");
                            const remark = remarks.length > 0 ? remarks.join(" | ") : "";

                            extractedResults.push({
                                Sno: item.Sno || (index + 1).toString(),
                                consumer: item.ConsumerNumber,
                                proposedSolarCapacity: capacity,
                                capacityUtilizationFactor: cuf,
                                remark,
                            });

                            cy.log(`✅ Saved result for ${item.ConsumerNumber}: capacity=${capacity}, CUF=${cuf}`);

                            // Write results dynamically after every iteration
                            cy.writeFile("cypress/data/solar_results.json", extractedResults);
                            cy.log(`💾 solar_results.json updated — total records: ${extractedResults.length}`);
                        });
                    });

                    // ---------- NEXT ID / RETURN TO SEARCH ----------
                    cy.contains('button', 'Back to Application').click({ force: true });
                    cy.wait(1000);

                }); // end cy.then

            }); // end data.forEach

            // Final error write
            cy.then(() => {
                if (error.length > 0) {
                    cy.writeFile("cypress/data/output_errors.json", { error });
                }
                cy.log(`🏁 Finished processing — ${extractedResults.length} results saved, ${error.length} errors recorded.`);
            });

        }); // end cy.fixture

    });

});
