describe("Fill form using JSON data and generate result JSON", () => {
  let error = [];
  let extractedResults = [];
  let noResultAlert = false;

  beforeEach(() => {
    noResultAlert = false;
    cy.on("window:alert", (txt) => {
      if (txt.includes("No results found")) {
        noResultAlert = true;
      }
    });
    cy.visit("/#/rooftop-visualisation");
  });

  it("Process all consumers from JSON", () => {
    // ---------- HELPERS ----------
    const safeConsumption = (val) => (!val || val === 0 ? 2 : val);
    const safeBill = (val) => (!val || val === 0 ? 2 : val);

    cy.fixture("file1.json").then((data) => {
      const totalItems = data.length; // ← track total for final-write detection

      data.forEach((item, index) => {
        cy.log(`Processing ${index + 1}/${totalItems}: ${item.ConsumerNumber}`);

        // ---------- SELECT STATE ----------
        cy.get('p-dropdown[formcontrolname="state"]').click();
        cy.contains(
          ".p-dropdown-item",
          new RegExp(`^${item.State}$`, "i"),
        ).click();
        cy.wait(1000);

        // ---------- SELECT DISTRICT ----------
        cy.get('p-dropdown[formcontrolname="district"]').click();
        cy.contains(
          ".p-dropdown-item",
          new RegExp(`^${item.District}$`, "i"),
        ).click();
        cy.wait(1000);

        // ---------- SELECT DISCOM ----------
        cy.get('p-dropdown[formcontrolname="discom"]').click();
        cy.get("body").then(($body) => {
          if ($body.text().includes("No results found")) {
            error.push({
              consumer: item.ConsumerNumber,
              error: "No discom found",
            });
            cy.log("❌ No discom");
            return;
          }
          cy.contains(".p-dropdown-item", new RegExp(item.DISCOM, "i")).click({
            force: true,
          });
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

        cy.contains("button.p-button", "Find my Rooftop").click();
        cy.wait(2000);

        cy.then(() => {
          if (noResultAlert) {
            error.push({
              consumer: item.ConsumerNumber,
              error: "No results found",
            });
            noResultAlert = false;
            cy.contains("button", "Back to Application").click({ force: true });
            return;
          }

          // ---------- PAUSE 1 ----------
          cy.pause();

          cy.contains("h1, h2, h3, .title", "Electricity Consumption", {
            timeout: 10000,
          }).should("be.visible");
          cy.wait(1000);

          // ---------- ASK MODE AFTER RESUME ----------
          cy.window().then((win) => {
            const choice = win.prompt(
              "📋 Choose fill mode for: " +
                item.ConsumerNumber +
                "\n\n" +
                "1 → Fill existing monthly rows (old UI)\n" +
                '2 → Use "Add Electricity Consumption" button with average month (new UI)\n\n' +
                "Enter 1 or 2:",
            );

            const fillMode = choice === "2" ? "add-new" : "existing";
            cy.log(`✅ Fill mode selected: ${fillMode}`);

            // ============================================================
            // MODE 1: Fill existing monthly rows
            // ============================================================
            if (fillMode === "existing") {
              cy.log("🔧 Mode 1: Filling existing monthly rows");

              const monthlyOrder = [
                "january",
                "february",
                "march",
                "april",
                "may",
                "june",
                "july",
                "august",
                "september",
                "october",
                "november",
                "december",
              ];

              monthlyOrder.forEach((month) => {
                const data_month = item.MonthlyConsumption[month];
                if (!data_month) return;

                const label = month.charAt(0).toUpperCase() + month.slice(1);
                const consumptionVal = safeConsumption(data_month.consumption);
                const billVal = safeBill(data_month.bill);

                if (!data_month.consumption || data_month.consumption === 0)
                  cy.log(
                    `⚠️ ${label}: consumption was ${data_month.consumption} → overriding to 1`,
                  );
                if (!data_month.bill || data_month.bill === 0)
                  cy.log(
                    `⚠️ ${label}: bill was ${data_month.bill} → overriding to 1`,
                  );

                cy.contains(label).then(($el) => {
                  const $row =
                    $el.closest("tr") ||
                    $el.closest('[class*="row"]') ||
                    $el.parent();

                  cy.wrap($row).within(() => {
                    cy.get("input").then(($inputs) => {
                      if ($inputs.length >= 2) {
                        cy.wrap($inputs.eq(0))
                          .clear({ force: true })
                          .type(consumptionVal.toString(), { force: true });
                        cy.wrap($inputs.eq(1))
                          .clear({ force: true })
                          .type(billVal.toString(), { force: true });
                      } else if ($inputs.length === 1) {
                        cy.wrap($inputs.eq(0))
                          .clear({ force: true })
                          .type(consumptionVal.toString(), { force: true });
                      }
                    });
                  });
                });
              });

              cy.wait(500);
              cy.contains("button", "Submit").click({ force: true });
              cy.wait(1000);
            }

            // ============================================================
            // MODE 2: Add Electricity Consumption modal → average month
            // ============================================================
            else if (fillMode === "add-new") {
              cy.log("🔧 Mode 2: Using Add Electricity Consumption modal");

              const monthly = item.MonthlyConsumption;
              const months = Object.keys(monthly);
              const total = months.reduce(
                (sum, m) => sum + (monthly[m]?.consumption || 0),
                0,
              );
              const average = total / months.length;

              let closestMonth = months[0];
              let closestDiff = Infinity;
              months.forEach((m) => {
                const consumption = monthly[m]?.consumption || 0;
                const diff = Math.abs(consumption - average);
                if (diff < closestDiff) {
                  closestDiff = diff;
                  closestMonth = m;
                }
              });

              const closestData = monthly[closestMonth];
              const consumptionVal = safeConsumption(closestData?.consumption);
              const billVal = safeBill(closestData?.bill);
              const closestLabel =
                closestMonth.charAt(0).toUpperCase() + closestMonth.slice(1);

              cy.log(
                `📊 Average: ${average.toFixed(2)} kWh → Closest month: ${closestLabel} (${consumptionVal} kWh, ₹${billVal})`,
              );

              cy.contains("button", "Add Electricity Consumption").click({
                force: true,
              });
              cy.wait(800);

              cy.get("ngb-modal-window").within(() => {
                cy.get("input")
                  .eq(0)
                  .clear({ force: true })
                  .type(closestLabel, { force: true });
                cy.wait(400);
              });

              cy.get("body").then(($body) => {
                const hasNgbDropdown =
                  $body.find("ngb-typeahead-window").length > 0;
                const hasNativeList =
                  $body.find('[class*="dropdown-item"]').length > 0;
                const hasMatOption = $body.find("mat-option").length > 0;

                if (hasNgbDropdown) {
                  cy.get("ngb-typeahead-window")
                    .contains("button, .dropdown-item", closestLabel)
                    .click({ force: true });
                } else if (hasNativeList) {
                  cy.get('[class*="dropdown-item"]')
                    .contains(closestLabel)
                    .click({ force: true });
                } else if (hasMatOption) {
                  cy.get("mat-option")
                    .contains(closestLabel)
                    .click({ force: true });
                } else {
                  cy.get("ngb-modal-window select").then(($sel) => {
                    if ($sel.length > 0) {
                      cy.wrap($sel).select(closestLabel, { force: true });
                    } else {
                      cy.log(
                        `⚠️ Could not find dropdown for month — leaving typed value: ${closestLabel}`,
                      );
                    }
                  });
                }
              });

              cy.wait(400);

              cy.get("ngb-modal-window").within(() => {
                cy.get("input")
                  .eq(0)
                  .clear({ force: true })
                  .type(consumptionVal.toString(), { force: true });
                cy.get("input")
                  .eq(1)
                  .clear({ force: true })
                  .type(billVal.toString(), { force: true });
                cy.wait(300);
                cy.contains("button", "Save").click({ force: true });
              });

              cy.wait(800);
              cy.contains("button", "Submit").click({ force: true });
              cy.wait(1000);
            }
          }); // end cy.window prompt

          // ---------- PAUSE 2 ----------
          cy.pause();

          // ---------- EXTRACT SOLAR RESULTS ----------
          cy.then(() => {
            const extractRowValue = (labelText) =>
              cy
                .contains(
                  "td, th, .p-datatable-column, [class*='col']",
                  labelText,
                )
                .then(($label) => {
                  const $row = $label.closest("tr");
                  if ($row.length) {
                    return $row.find("td").last().text().trim();
                  }
                  return $label.next().text().trim();
                });

            // ---------- CHAINED: both values resolved before push ----------
            extractRowValue("Proposed Solar Rooftop System Capacity").then(
              (capacity) => {
                cy.log(`📦 Proposed Solar Capacity: ${capacity}`);

                extractRowValue("Capacity Utilization Factor (CUF)").then(
                  (cuf) => {
                    cy.log(`⚡ CUF: ${cuf}`);

                    const capacityNum = parseFloat(capacity) || 0;
                    const cufNum = parseFloat(cuf) || 0;

                    const remarks = [];
                    if (capacityNum === 0)
                      remarks.push("Proposed Capacity = 0kWp");
                    if (cufNum < 16) remarks.push("CUF < 16%");
                    const remark =
                      remarks.length > 0 ? remarks.join(" | ") : "";

                    extractedResults.push({
                      Sno: item.Sno,
                      consumer: item.ConsumerNumber,
                      proposedSolarCapacity: capacity,
                      capacityUtilizationFactor: cuf,
                      remark,
                    });

                    cy.log(
                      `✅ Saved result for ${item.ConsumerNumber}: capacity=${capacity}, CUF=${cuf}, remark="${remark}"`,
                    );

                    // ---------- WRITE FILE AFTER EVERY PUSH ----------
                    // This guarantees data is saved even if a later iteration fails
                    cy.writeFile(
                      "cypress/data/solar_results.json",
                      extractedResults,
                    );
                    cy.log(
                      `💾 solar_results.json updated — total records: ${extractedResults.length}`,
                    );
                  },
                );
              },
            );
          }); // end extract block

          cy.pause();
          cy.intercept("GET", "**/download*").as("pdf");

          cy.contains("Download").click();

          cy.wait("@pdf").then((interception) => {
            const pdfUrl = interception.request.url;

            cy.log(pdfUrl);

            cy.request({
              url: pdfUrl,
              encoding: "binary",
            }).then((response) => {
              cy.writeFile(
                "cypress/downloads/report.pdf",
                response.body,
                "binary",
              );
            });
          });
          cy.pause();

          // ---------- BACK FOR NEXT CONSUMER ----------
          cy.contains("button", "Back to Application").click({ force: true });
          cy.wait(1000);
        }); // end cy.then
      }); // end forEach

      // ---------- FINAL WRITE (safety net after all iterations) ----------
      cy.then(() => {
        cy.writeFile("cypress/data/output_errors.json", { error });
        cy.writeFile("cypress/data/solar_resultstemp.json", extractedResults);
        cy.log(
          `🏁 Final write complete — ${extractedResults.length} solar results, ${error.length} errors`,
        );
      });
    }); // end fixture
  });
});