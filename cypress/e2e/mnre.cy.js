describe('Fill form using JSON data and generate result JSON', () => {

    let nonflown = [];
    let flown = [];
    let error = [];
    let noResultAlert = false;

    beforeEach(() => {

        noResultAlert = false;

        cy.on('window:alert', (txt) => {
            if (txt.includes('No results found')) {
                noResultAlert = true;
            }
        });

        cy.visit('/#/rooftop-visualisation');
    });

    it('Process all consumers from JSON', () => {

        // // ---------- LOGIN ----------
        // cy.get('input[formcontrolname="email"]', { timeout: 200000 })
        //     .type('SunLife_India');

        // cy.get('p-password input')
        //     .type('Avion@123');

        // cy.pause(); // captcha

        // cy.url({ timeout: 120000 })
        //     .should('include', '/#/rooftop-visualisation');

        // cy.get('#rooftop-visualisation', { timeout: 20000 })
        //     .click();

        // ---------- LOAD JSON ----------
        cy.fixture('file1.json').then((data) => {

            data.forEach((item, index) => {

                cy.log(`Processing: ${item.ConsumerNumber}`);

                // ---------- SELECT STATE ----------
                cy.get('p-dropdown[formcontrolname="state"]')
                    .click();

                cy.contains('.p-dropdown-item',
                    new RegExp(`^${item.State}$`, 'i'))
                    .click();

                cy.wait(1000);

                // ---------- SELECT DISTRICT ----------
                cy.get('p-dropdown[formcontrolname="district"]')
                    .click();

                cy.contains('.p-dropdown-item',
                    new RegExp(`^${item.District}$`, 'i'))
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

                        cy.log("❌ No discom");

                        return;
                    }

                    cy.contains('.p-dropdown-item',
                        new RegExp(item.DISCOM, 'i'))
                        .click({ force: true });
                });

                // ---------- FILL FORM ----------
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

                        cy.contains('button.p-element', 'Back to Application')
                            .click({ force: true });

                        return;
                    }
                    cy.pause();
                    // // ---------- SUCCESS FLOW ----------
                    // cy.contains('button', 'Yes, This is my roof', { timeout: 200000 })
                    //     .click();

                    // cy.url({ timeout: 600000 })
                    //     .should('match', /areaselection|polygonselection/);

                    // cy.url().then((url) => {

                    //     if (url.includes('areaselection')) {

                    //         nonflown.push({
                    //             consumer: item.ConsumerNumber,
                    //             type: 'Nonflown'
                    //         });

                    //     } else if (url.includes('polygonselection')) {

                    //         flown.push({
                    //             consumer: item.ConsumerNumber,
                    //             type: 'Flown'
                    //         });
                    //     }
                    // });

                    // cy.wait(2000);

                    // cy.contains('button.p-element', 'Back to Application')
                    //     .click({ force: true });

                });

            });

        }).then(() => {

            // // ---------- SAVE RESULTS ----------
            // if (error.length > 0) {
            //     cy.task('writeJson', {
            //         filename: `cypress/fixtures/Error.json`,
            //         data: error
            //     });
            // }

            // if (flown.length > 0) {
            //     cy.task('writeJson', {
            //         filename: `cypress/fixtures/Flown.json`,
            //         data: flown
            //     });
            // }

            // if (nonflown.length > 0) {
            //     cy.task('writeJson', {
            //         filename: `cypress/fixtures/Nonflown.json`,
            //         data: nonflown
            //     });
            // }

        });

    });

});