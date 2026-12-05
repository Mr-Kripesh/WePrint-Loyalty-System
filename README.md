# WePrint | NFC Loyalty Management System

A locally hosted, NFC-powered customer loyalty management system designed for a real-world printing business.

## Overview

WePrint simplifies customer loyalty management by integrating physical NFC cards with a digital rewards platform. Customers can tap their cards to identify their accounts, accumulate eligible rewards, and track their balances.

## Key Features

- NFC card enrollment and authentication
- Regular and VIP membership management
- Automated loyalty points
- Cash reward redemption
- Administrative dashboard
- Real-time customer-facing display
- Transaction history and activity tracking
- Offline operation on Windows
- Local database storage

## Technology Stack

| Technology | Purpose |
|---|---|
| JavaScript | Application interface |
| Node.js | Backend server |
| Python | NFC hardware integration |
| SQLite | Local database |
| REST APIs | Component communication |
| ACS ACR1552U | NFC card reader |
| MIFARE DESFire EV3 | Contactless loyalty cards |

## System Architecture

NFC Card → ACS NFC Reader → Python Companion → Node.js Backend → SQLite Database & Dashboard

## Getting Started

1. Download and extract the application.
2. Install Node.js and Python.
3. Start the local WePrint server.
4. Configure the NFC reader using the included setup instructions.
5. Open the administrative dashboard at http://127.0.0.1:8787.

For detailed installation instructions, refer to README-LOCAL.txt.

## Project Experience

This project involved local application deployment, NFC hardware integration, database management, card authentication, and troubleshooting real-world technical challenges using AI-assisted development.

## Author

Kripesh Raj Panta

Computer Science Student | Aspiring Software Engineer
