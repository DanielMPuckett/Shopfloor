# Shopfloor tool documents

Shopfloor will build 161 tools in 36 groups. Each tool has one file that says what it must do, how it connects to Shopfloor, how a pipeline uses it, and where to see similar tools at work.

Read [how tools work in Shopfloor](how-tools-work.md) first. It holds the rules every tool shares.

Five of them are built: the [Schematic editor](circuit-lab/schematic-editor.md), the [Packet analyzer](network-lab-and-packet-analyzer/packet-analyzer.md), the [Work board and backlog](project-and-product-planning/work-board-and-backlog.md), the [Isolated run space](safe-sandbox/isolated-run-space.md) and the [Password and secrets vault](code-and-dependency-security/password-and-secrets-vault.md). Each document gives its status.

The [source of truth](source-of-truth.html) lists all of them on one page, with a switch for each tool and a button that copies the list. Download it and open it in a browser to use it.

## Software engineering

### Diagrams and wireframes

| Tool                                                              | What it does                                                                        |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [Diagram editor](diagrams-and-wireframes/diagram-editor.md)       | Draws flowcharts, sequence, database and architecture diagrams by hand or from text |
| [Whiteboard](diagrams-and-wireframes/whiteboard.md)               | Endless canvas for sketches, notes and planning                                     |
| [Wireframe builder](diagrams-and-wireframes/wireframe-builder.md) | Lays out screens from ready-made parts and links them into a click-through          |

### API client and web traffic inspector

| Tool                                                                                           | What it does                                                                    |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| [API client](api-client-and-web-traffic-inspector/api-client.md)                               | Sends, saves and organizes API requests, with environments and automatic checks |
| [Mock API server](api-client-and-web-traffic-inspector/mock-api-server.md)                     | Imitates an API that is not built or not available                              |
| [Web traffic inspector](api-client-and-web-traffic-inspector/web-traffic-inspector.md)         | Captures, changes and replays traffic between an app and its server             |
| [Web vulnerability scanner](api-client-and-web-traffic-inspector/web-vulnerability-scanner.md) | Checks a web app you are authorized to test for known weaknesses                |

### Code workspace

| Tool                                                                                 | What it does                                                              |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| [Code editor](code-workspace/code-editor.md)                                         | Edits code with completion, navigation and error checks                   |
| [Git client](code-workspace/git-client.md)                                           | Shows history and branches, and helps commit, merge and resolve conflicts |
| [Code review](code-workspace/code-review.md)                                         | Reviews changes line by line, with comments and approval                  |
| [Code quality checker](code-workspace/code-quality-checker.md)                       | Measures bugs, duplication and complexity against project rules           |
| [Development environment manager](code-workspace/development-environment-manager.md) | Installs and switches the tool versions each project needs                |
| [Local AI model runner](code-workspace/local-ai-model-runner.md)                     | Runs AI models on your own computer                                       |

### Test lab

| Tool                                                             | What it does                                                                 |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [Test runner](test-lab/test-runner.md)                           | Finds, runs and explains unit, integration and browser tests                 |
| [Input and output testing](test-lab/input-and-output-testing.md) | Tests software from its inputs and outputs alone, using many generated cases |
| [Fuzzer](test-lab/fuzzer.md)                                     | Feeds broken input to a program to find crashes and flaws                    |
| [Load tester](test-lab/load-tester.md)                           | Measures how an app behaves with many users                                  |
| [Debugger and profiler](test-lab/debugger-and-profiler.md)       | Steps through running code and shows what is slow                            |

### Database workbench

| Tool                                                         | What it does                                                     |
| ------------------------------------------------------------ | ---------------------------------------------------------------- |
| [Database client](database-workbench/database-client.md)     | Connects to databases to browse, edit and query                  |
| [Schema designer](database-workbench/schema-designer.md)     | Draws tables and relations, and writes the database code         |
| [Migration manager](database-workbench/migration-manager.md) | Compares schemas and tests each change on a throwaway copy first |

## Mobile development

### Mobile studio

| Tool                                                                                | What it does                                                         |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| [Mobile app workspace](mobile-studio/mobile-app-workspace.md)                       | Creates, runs and edits phone apps, with changes shown at once       |
| [Phone emulator and simulator](mobile-studio/phone-emulator-and-simulator.md)       | Runs apps on pretend phones and tablets in many sizes and versions   |
| [Connected phone manager](mobile-studio/connected-phone-manager.md)                 | Shows, controls and installs apps on a real phone from the desktop   |
| [Mobile layout and app inspector](mobile-studio/mobile-layout-and-app-inspector.md) | Shows how a running screen is built, with its data and network calls |
| [Mobile performance profiler](mobile-studio/mobile-performance-profiler.md)         | Measures start time, smoothness, memory and battery use              |
| [App build and signing manager](mobile-studio/app-build-and-signing-manager.md)     | Builds and signs release files and looks after the keys              |
| [App store release manager](mobile-studio/app-store-release-manager.md)             | Checks, uploads and gradually releases apps to the stores            |
| [Over-the-air updater](mobile-studio/over-the-air-updater.md)                       | Sends small fixes to installed apps without a new store release      |
| [Push notification tester](mobile-studio/push-notification-tester.md)               | Previews and tests phone notifications                               |
| [Mobile crash reporter](mobile-studio/mobile-crash-reporter.md)                     | Collects crashes from phones and points to the line of code          |
| [In-app purchase tester](mobile-studio/in-app-purchase-tester.md)                   | Tests purchases and subscriptions without real money                 |
| [Mobile app security checker](mobile-studio/mobile-app-security-checker.md)         | Finds unsafe storage, keys and permissions in an app file            |
| [App store listing kit](mobile-studio/app-store-listing-kit.md)                     | Makes store pictures and texts in every required size and language   |

## Electrical engineering

### Circuit lab

| Tool                                                                      | What it does                                                             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [Schematic editor](circuit-lab/schematic-editor.md)                       | Draws circuits from a parts library and checks the wiring                |
| [Circuit simulator](circuit-lab/circuit-simulator.md)                     | Runs a schematic and shows voltages and currents over time and frequency |
| [Power electronics simulator](circuit-lab/power-electronics-simulator.md) | Simulates converters, motor drives and heat losses                       |

### Device simulator

| Tool                                                                             | What it does                                                        |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [Virtual circuit board](device-simulator/virtual-circuit-board.md)               | Runs firmware on a simulated board with sensors, screens and motors |
| [Firmware workspace](device-simulator/firmware-workspace.md)                     | Writes, builds and manages code for microcontrollers                |
| [Device flasher and debugger](device-simulator/device-flasher-and-debugger.md)   | Loads firmware onto real boards and pauses it to inspect            |
| [Serial monitor and plotter](device-simulator/serial-monitor-and-plotter.md)     | Shows and graphs live data from a connected device                  |
| [Signal and instrument viewer](device-simulator/signal-and-instrument-viewer.md) | Reads scopes, meters and logic analyzers and decodes signals        |

### Digital logic lab

| Tool                                                                    | What it does                                                |
| ----------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Logic designer](digital-logic-lab/logic-designer.md)                   | Builds circuits from gates and shows them working           |
| [Hardware code simulator](digital-logic-lab/hardware-code-simulator.md) | Simulates Verilog and VHDL designs and shows waveforms      |
| [FPGA builder](digital-logic-lab/fpga-builder.md)                       | Turns a hardware design into a file for a programmable chip |

### Circuit board designer

| Tool                                                                       | What it does                                                |
| -------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [Board layout editor](circuit-board-designer/board-layout-editor.md)       | Places parts and routes copper, with rule checks            |
| [Signal quality checker](circuit-board-designer/signal-quality-checker.md) | Predicts noise, delay and power problems on a board         |
| [Factory file exporter](circuit-board-designer/factory-file-exporter.md)   | Creates and checks the files and parts list a factory needs |
| [Enclosure designer](circuit-board-designer/enclosure-designer.md)         | Models a 3D case that fits the board                        |

### Device buses and industrial protocols

| Tool                                                                                                          | What it does                                         |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| [Smart device message client](device-buses-and-industrial-protocols/smart-device-message-client.md)           | Sends and watches messages between connected devices |
| [Vehicle and machine bus analyzer](device-buses-and-industrial-protocols/vehicle-and-machine-bus-analyzer.md) | Reads and sends messages on CAN networks             |
| [Industrial protocol tester](device-buses-and-industrial-protocols/industrial-protocol-tester.md)             | Talks to factory controllers and sensors             |

### Wireless and radio

| Tool                                                                             | What it does                                                        |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [Radio signal viewer](wireless-and-radio/radio-signal-viewer.md)                 | Shows, records and decodes radio signals                            |
| [Wi-Fi and Bluetooth auditor](wireless-and-radio/wi-fi-and-bluetooth-auditor.md) | Checks the security of wireless networks you are authorized to test |
| [Antenna and filter designer](wireless-and-radio/antenna-and-filter-designer.md) | Calculates and simulates radio parts                                |

### Chip design

| Tool                                                          | What it does                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------ |
| [Chip layout workspace](chip-design/chip-layout-workspace.md) | Designs a chip from logic to factory layout with open factory data |

## IT

### Terminal and remote access

| Tool                                                                                 | What it does                                                   |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| [Terminal](terminal-and-remote-access/terminal.md)                                   | Tabbed command line with history, search and reusable commands |
| [Server connection manager](terminal-and-remote-access/server-connection-manager.md) | Saves servers, opens secure sessions and moves files           |
| [Remote desktop](terminal-and-remote-access/remote-desktop.md)                       | Views and controls another computer's screen                   |
| [Script library](terminal-and-remote-access/script-library.md)                       | Stores reusable scripts and runs them on one or many machines  |

### Containers and infrastructure

| Tool                                                                                          | What it does                                                       |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [Container manager](containers-and-infrastructure/container-manager.md)                       | Builds, runs and inspects containers                               |
| [Cluster explorer](containers-and-infrastructure/cluster-explorer.md)                         | Shows and controls apps running on Kubernetes                      |
| [Infrastructure planner](containers-and-infrastructure/infrastructure-planner.md)             | Describes servers and cloud resources as code and previews changes |
| [Server configuration manager](containers-and-infrastructure/server-configuration-manager.md) | Keeps many machines set up the same way                            |
| [Local cloud emulator](containers-and-infrastructure/local-cloud-emulator.md)                 | Imitates cloud services on your computer for testing               |

### Network lab and packet analyzer

| Tool                                                                                          | What it does                                                   |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [Packet analyzer](network-lab-and-packet-analyzer/packet-analyzer.md)                         | Captures and decodes network traffic                           |
| [Network simulator](network-lab-and-packet-analyzer/network-simulator.md)                     | Draws a network and runs it with virtual routers and computers |
| [Network troubleshooting kit](network-lab-and-packet-analyzer/network-troubleshooting-kit.md) | Tests connections, routes, names and speed                     |
| [Address and device records](network-lab-and-packet-analyzer/address-and-device-records.md)   | Keeps a list of networks, addresses and equipment              |

### Monitoring

| Tool                                                   | What it does                                              |
| ------------------------------------------------------ | --------------------------------------------------------- |
| [Metrics dashboards](monitoring/metrics-dashboards.md) | Graphs the health of machines and apps                    |
| [Request tracing](monitoring/request-tracing.md)       | Follows one request through every service to find delays  |
| [Uptime checks](monitoring/uptime-checks.md)           | Tests whether sites and services respond                  |
| [On-call alerts](monitoring/on-call-alerts.md)         | Sends alerts to the right person and escalates if ignored |

### Local services

| Tool                                                                 | What it does                                                 |
| -------------------------------------------------------------------- | ------------------------------------------------------------ |
| [Local web server](local-services/local-web-server.md)               | Serves sites with secure addresses and routing               |
| [File and object storage](local-services/file-and-object-storage.md) | Stores files with cloud-style access                         |
| [Email catcher](local-services/email-catcher.md)                     | Catches test emails so none reach real people                |
| [Sign-in server](local-services/sign-in-server.md)                   | Adds logins, single sign-on and extra sign-in checks to apps |
| [User directory manager](local-services/user-directory-manager.md)   | Manages users, groups and policies                           |
| [Backup and recovery](local-services/backup-and-recovery.md)         | Makes encrypted backups and tests that they restore          |

### Service desk and device management

| Tool                                                                                             | What it does                                           |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| [Help desk](service-desk-and-device-management/help-desk.md)                                     | Receives requests and tracks them to an answer         |
| [Change and incident records](service-desk-and-device-management/change-and-incident-records.md) | Tracks planned changes, outages and approvals          |
| [Asset inventory](service-desk-and-device-management/asset-inventory.md)                         | Lists computers, software and licenses                 |
| [Device manager](service-desk-and-device-management/device-manager.md)                           | Applies settings, updates and policies to many devices |

## Cyber security

### Code and dependency security

| Tool                                                                                                     | What it does                                                            |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [Secret scanner](code-and-dependency-security/secret-scanner.md)                                         | Finds passwords and keys left in code and its history                   |
| [Dependency scanner](code-and-dependency-security/dependency-scanner.md)                                 | Finds libraries with known flaws and lists every software part          |
| [Code security scanner](code-and-dependency-security/code-security-scanner.md)                           | Finds risky patterns in your own code and explains the fix              |
| [Vulnerability scanner](code-and-dependency-security/vulnerability-scanner.md)                           | Checks computers and services for known flaws and missing updates       |
| [Cloud security checker](code-and-dependency-security/cloud-security-checker.md)                         | Finds unsafe settings in cloud accounts and infrastructure files        |
| [Password and secrets vault](code-and-dependency-security/password-and-secrets-vault.md)                 | Stores logins, keys and certificates and hands them to pipelines safely |
| [Encryption and certificate toolkit](code-and-dependency-security/encryption-and-certificate-toolkit.md) | Creates keys and certificates, and encrypts, signs and checks files     |
| [Compliance evidence tracker](code-and-dependency-security/compliance-evidence-tracker.md)               | Matches security controls to proof for an audit                         |

### Security engagement workspace

| Tool                                                                                      | What it does                                                                        |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [Engagement manager](security-engagement-workspace/engagement-manager.md)                 | Records authorized targets, dates, rules, evidence and progress for a security test |
| [Network discovery scanner](security-engagement-workspace/network-discovery-scanner.md)   | Finds machines, open ports and services inside the authorized scope                 |
| [Asset and link map](security-engagement-workspace/asset-and-link-map.md)                 | Gathers public information and draws how people, domains and systems connect        |
| [Exploit validation](security-engagement-workspace/exploit-validation.md)                 | Confirms that a found weakness is real, with safe checks and recorded proof         |
| [Findings and report writer](security-engagement-workspace/findings-and-report-writer.md) | Turns findings into a clear report with severity, proof and fixes                   |

### Detection and log analysis

| Tool                                                                                           | What it does                                                           |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [Log search and security alerts](detection-and-log-analysis/log-search-and-security-alerts.md) | Collects logs, searches them and raises alerts                         |
| [Detection rule editor](detection-and-log-analysis/detection-rule-editor.md)                   | Writes detection rules and tests them against recorded attacks         |
| [Endpoint monitor](detection-and-log-analysis/endpoint-monitor.md)                             | Watches processes, files and connections on your computers for threats |
| [Network intrusion detector](detection-and-log-analysis/network-intrusion-detector.md)         | Inspects network traffic for known attacks                             |
| [Incident response playbooks](detection-and-log-analysis/incident-response-playbooks.md)       | Guides and automates the steps after an alert                          |

### Attack and defense exercises

| Tool                                                                                       | What it does                                                       |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| [Attack simulator](attack-and-defense-exercises/attack-simulator.md)                       | Runs a small known attack technique to see whether defenses notice |
| [Coverage map](attack-and-defense-exercises/coverage-map.md)                               | Shows which known attack techniques you can detect                 |
| [Security awareness training](attack-and-defense-exercises/security-awareness-training.md) | Runs consented practice phishing and short lessons                 |

### Reverse engineering and malware analysis

| Tool                                                                                                   | What it does                                                        |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| [Disassembler and decompiler](reverse-engineering-and-malware-analysis/disassembler-and-decompiler.md) | Turns a compiled program back into readable code                    |
| [Firmware analyzer](reverse-engineering-and-malware-analysis/firmware-analyzer.md)                     | Unpacks device firmware and lists what is inside                    |
| [Malware analyzer](reverse-engineering-and-malware-analysis/malware-analyzer.md)                       | Examines a suspicious file in isolation and explains what it can do |
| [Data decoder](reverse-engineering-and-malware-analysis/data-decoder.md)                               | Converts, decodes and decrypts data step by step                    |

### Forensics

| Tool                                                                | What it does                                                         |
| ------------------------------------------------------------------- | -------------------------------------------------------------------- |
| [Disk and file examiner](forensics/disk-and-file-examiner.md)       | Recovers and searches files from a copied disk                       |
| [Memory examiner](forensics/memory-examiner.md)                     | Finds processes and hidden code in a memory capture                  |
| [Timeline and case manager](forensics/timeline-and-case-manager.md) | Joins all evidence into one timeline with a record of who handled it |

### Identity and password auditing

| Tool                                                                                     | What it does                                                   |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [Access path mapper](identity-and-password-auditing/access-path-mapper.md)               | Shows how a normal account could reach admin rights            |
| [Password strength auditor](identity-and-password-auditing/password-strength-auditor.md) | Tests password strength on systems you are authorized to audit |

## Design

### Design studio

| Tool                                                              | What it does                                                            |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| [Interface designer](design-studio/interface-designer.md)         | Designs screens with frames, automatic layout, components and variants  |
| [Prototype builder](design-studio/prototype-builder.md)           | Adds clicks, animation and logic so a design feels real                 |
| [Design system manager](design-studio/design-system-manager.md)   | Keeps colors, type, spacing and components in one place, linked to code |
| [Design handoff](design-studio/design-handoff.md)                 | Shows measurements, assets and code for a finished design               |
| [Visual website builder](design-studio/visual-website-builder.md) | Builds responsive web pages by dragging, and exports clean code         |
| [Accessibility checker](design-studio/accessibility-checker.md)   | Checks contrast, labels, keyboard use and reading order                 |

### Image and motion editor

| Tool                                                                          | What it does                                         |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| [Photo and image editor](image-and-motion-editor/photo-and-image-editor.md)   | Edits images with layers, masks and adjustments      |
| [Vector illustrator](image-and-motion-editor/vector-illustrator.md)           | Draws logos, icons and illustrations                 |
| [Template graphics maker](image-and-motion-editor/template-graphics-maker.md) | Makes social posts, slides and flyers from templates |
| [Page layout](image-and-motion-editor/page-layout.md)                         | Lays out brochures, books and manuals for print      |
| [Motion graphics editor](image-and-motion-editor/motion-graphics-editor.md)   | Animates graphics on a timeline                      |
| [Video editor](image-and-motion-editor/video-editor.md)                       | Cuts and exports video and sound                     |

## QA

### QA workspace

| Tool                                                                     | What it does                                                              |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| [Test case manager](qa-workspace/test-case-manager.md)                   | Stores test cases, plans, runs and results, linked to requirements        |
| [Bug tracker](qa-workspace/bug-tracker.md)                               | Records bugs with steps, screenshots and logs, then follows them to a fix |
| [Visual comparison testing](qa-workspace/visual-comparison-testing.md)   | Compares screenshots and flags unwanted changes                           |
| [Test recorder](qa-workspace/test-recorder.md)                           | Records clicks and turns them into repeatable tests without code          |
| [Browser and device testing](qa-workspace/browser-and-device-testing.md) | Runs tests across browsers, emulators and connected phones                |
| [Test data generator](qa-workspace/test-data-generator.md)               | Creates realistic but fake data for tests                                 |

## Project and product planning

### Project and product planning

| Tool                                                                                           | What it does                                                    |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| [Work board and backlog](project-and-product-planning/work-board-and-backlog.md)               | Tracks tasks through custom stages, with sprints and automation |
| [Timeline and schedule planner](project-and-product-planning/timeline-and-schedule-planner.md) | Plans dates, dependencies and workload                          |
| [Product roadmap](project-and-product-planning/product-roadmap.md)                             | Ranks ideas, links them to feedback and shows what comes next   |
| [Custom tables](project-and-product-planning/custom-tables.md)                                 | Builds small databases with forms and several views             |
| [Internal app builder](project-and-product-planning/internal-app-builder.md)                   | Makes simple tools on top of databases and APIs                 |
| [User research hub](project-and-product-planning/user-research-hub.md)                         | Runs surveys and prototype tests, and organizes what users said |
| [Product analytics](project-and-product-planning/product-analytics.md)                         | Shows how people use an app, with funnels, heatmaps and replays |

## Technical writing

### Documentation studio

| Tool                                                                                     | What it does                                          |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| [Notes and wiki](documentation-studio/notes-and-wiki.md)                                 | Links pages, notes and decisions in local files       |
| [Documentation site builder](documentation-studio/documentation-site-builder.md)         | Turns pages in a repository into a searchable website |
| [API reference builder](documentation-studio/api-reference-builder.md)                   | Creates API pages with examples that run              |
| [Writing checker](documentation-studio/writing-checker.md)                               | Checks grammar, spelling, tone and a style guide      |
| [Step guide and screen recorder](documentation-studio/step-guide-and-screen-recorder.md) | Records your screen and turns the steps into a guide  |

## Data

### Data studio

| Tool                                                            | What it does                                           |
| --------------------------------------------------------------- | ------------------------------------------------------ |
| [Dashboard builder](data-studio/dashboard-builder.md)           | Builds charts and dashboards by dragging fields        |
| [Local data warehouse](data-studio/local-data-warehouse.md)     | Queries large files and many sources together with SQL |
| [Data pipeline builder](data-studio/data-pipeline-builder.md)   | Copies, cleans and reshapes data on a schedule         |
| [Data quality checks](data-studio/data-quality-checks.md)       | Tests data against rules and flags bad records         |
| [Model training tracker](data-studio/model-training-tracker.md) | Records machine learning runs, data and results        |

## DevOps

### Delivery and release

| Tool                                                                             | What it does                                                   |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [Build and deploy pipelines](delivery-and-release/build-and-deploy-pipelines.md) | Builds, tests and releases an app to your own servers or cloud |
| [Preview sites](delivery-and-release/preview-sites.md)                           | Gives each change its own running copy to look at              |
| [Package registry](delivery-and-release/package-registry.md)                     | Stores private packages and container images                   |
| [Feature flags](delivery-and-release/feature-flags.md)                           | Turns features on or off for some users without a new release  |
| [Error tracker](delivery-and-release/error-tracker.md)                           | Collects and groups errors from running apps                   |
| [Release notes and versions](delivery-and-release/release-notes-and-versions.md) | Sets version numbers and writes the change list                |

## Used by every field

### Safe sandbox

| Tool                                                               | What it does                                                                    |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| [Isolated run space](safe-sandbox/isolated-run-space.md)           | Runs any command, app or AI agent with limits on files and network, then resets |
| [Virtual machine manager](safe-sandbox/virtual-machine-manager.md) | Creates, copies, saves and restores whole computers on your computer            |
| [Practice targets](safe-sandbox/practice-targets.md)               | Starts deliberately weak apps and machines to test against safely               |

### Notebooks and reports

| Tool                                                                                    | What it does                                               |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| [Code notebook](notebooks-and-reports/code-notebook.md)                                 | Mixes live code, charts and notes on one page              |
| [Maths and modelling workspace](notebooks-and-reports/maths-and-modelling-workspace.md) | Solves equations and simulates systems from block diagrams |
| [Report builder](notebooks-and-reports/report-builder.md)                               | Turns results from any tool into a finished PDF            |

### Shared server

| Tool                                                                        | What it does                                                                           |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [Optional self-hosted server](shared-server/optional-self-hosted-server.md) | Keeps chosen tools running when your computer is off and lets others join. You host it |
