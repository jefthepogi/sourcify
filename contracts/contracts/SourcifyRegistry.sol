// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AccessControlDefaultAdminRules} from "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";

/**
 * @title SourcifyRegistry
 * @notice On-chain anchor for academic credentials. Only a Keccak-256 document hash is anchored;
 *         the IPFS metadata CID is published in the CertificateIssued event rather than kept in
 *         storage (saves ~66k gas per issuance). Personal data never touches the ledger.
 *
 * Access model (OpenZeppelin AccessControl):
 *   - DEFAULT_ADMIN_ROLE : the contract owner. Authorises/de-authorises issuers, may revoke any certificate.
 *                          Ownership moves through a two-step transfer (AccessControlDefaultAdminRules).
 *   - ISSUER_ROLE        : may issue certificates and revoke the ones it issued.
 */
contract SourcifyRegistry is AccessControlDefaultAdminRules {
    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");
    // Public so tests, scripts and the web app can read the limits instead of repeating the numbers.
    uint256 public constant MAX_CID_LENGTH = 128;
    uint256 public constant MAX_NAME_LENGTH = 96;
    uint256 public constant MAX_REVOCATION_REASON_BYTES = 280;

    enum Status {
        NotFound,
        Valid,
        Revoked,
        Expired
    }
    /// @dev issuer (20 bytes) + expiresAt (8) + revoked (1) = 29 bytes: the whole record fits in ONE storage slot.
    ///      The metadata CID, issue time and revocation time live in events (CertificateIssued /
    ///      CertificateRevoked); their block timestamps are the issue and revocation times.
    struct Certificate {
        address issuer; // address(0) implies no certificate
        uint64 expiresAt; // 0 = never expires
        bool revoked;
    }

    mapping(bytes32 docHash => Certificate) private _certificates;
    mapping(address issuer => string name) private _issuerNames;

    event IssuerAuthorized(address indexed issuer, string name);
    event IssuerDeauthorized(address indexed issuer);
    event CertificateIssued(
        bytes32 indexed docHash,
        address indexed issuer,
        string metadataCID,
        uint64 expiresAt
    );
    event CertificateRevoked(bytes32 indexed docHash, address indexed revokedBy, string reason);

    error NotIssuer();
    error InvalidDocHash();
    error InvalidCID();
    error InvalidName();
    error InvalidExpiry();
    error AlreadyRegistered(bytes32 docHash);
    error UnknownCertificate(bytes32 docHash);
    error AlreadyRevoked(bytes32 docHash);
    error NotAllowedToRevoke();
    error InvalidRevocationReason();

    modifier onlyIssuer() {
        if (!hasRole(ISSUER_ROLE, msg.sender)) revert NotIssuer();
        _;
    }

    /**
     * @param initialOwner   Wallet that becomes owner (DEFAULT_ADMIN_ROLE) and the first issuer.
     * @param ownerName      Display name of the issuing institution shown to verifiers.
     * @param adminDelay     Seconds before a pending ownership transfer can be accepted (0 on local chains).
     */
    constructor(
        address initialOwner,
        string memory ownerName,
        uint48 adminDelay
    ) AccessControlDefaultAdminRules(adminDelay, initialOwner) {
        _authorizeIssuer(initialOwner, ownerName);
    }

    // ───────────────────────────── Issuer management ─────────────────────────────

    function authorizeIssuer(address issuer, string calldata name) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _authorizeIssuer(issuer, name);
    }

    function deauthorizeIssuer(address issuer) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _revokeRole(ISSUER_ROLE, issuer);
        emit IssuerDeauthorized(issuer);
    }

    function issuerName(address issuer) external view returns (string memory) {
        return _issuerNames[issuer];
    }

    // ───────────────────────────── Certificate lifecycle ─────────────────────────────

    function issueCertificate(
        bytes32 docHash,
        string calldata metadataCID,
        uint64 expiresAt
    ) external onlyIssuer {
        if (docHash == bytes32(0)) revert InvalidDocHash();
        uint256 len = bytes(metadataCID).length;
        if (len == 0 || len > MAX_CID_LENGTH) revert InvalidCID();
        // msg.sender holds ISSUER_ROLE so it is never address(0): a stored issuer doubles as the existence flag.
        if (_certificates[docHash].issuer != address(0)) revert AlreadyRegistered(docHash);
        if (expiresAt != 0 && expiresAt <= block.timestamp) revert InvalidExpiry();

        _certificates[docHash] = Certificate({
            issuer: msg.sender,
            expiresAt: expiresAt,
            revoked: false
        });
        emit CertificateIssued(docHash, msg.sender, metadataCID, expiresAt);
    }

    /// @notice The contract owner or the original issuer may revoke. Revocation is permanent.
    function revokeCertificate(bytes32 docHash, string calldata reason) external {
        Certificate storage cert = _certificates[docHash];
        address issuer = cert.issuer;
        if (issuer == address(0)) revert UnknownCertificate(docHash);
        if (cert.revoked) revert AlreadyRevoked(docHash);
        if (msg.sender != issuer && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAllowedToRevoke();
        if (bytes(reason).length > MAX_REVOCATION_REASON_BYTES) revert InvalidRevocationReason();

        cert.revoked = true;
        emit CertificateRevoked(docHash, msg.sender, reason);
    }

    // ───────────────────────────── Verification (read-only) ─────────────────────────────

    /// @return status      Computed lifecycle state.
    /// @return certificate Stored record (zeroed when NotFound). The CID and timestamps are in the events.
    /// @return issuerLabel Display name registered for the issuing wallet.
    function verify(
        bytes32 docHash
    ) external view returns (Status status, Certificate memory certificate, string memory issuerLabel) {
        certificate = _certificates[docHash]; // one SLOAD, copied to memory
        if (certificate.issuer == address(0)) {
            return (Status.NotFound, certificate, "");
        }
        issuerLabel = _issuerNames[certificate.issuer];
        if (certificate.revoked) status = Status.Revoked;
        else if (certificate.expiresAt != 0 && certificate.expiresAt <= block.timestamp) status = Status.Expired;
        else status = Status.Valid;
    }

    // ───────────────────────────── Internals ─────────────────────────────

    function _authorizeIssuer(address issuer, string memory name) private {
        uint256 len = bytes(name).length;
        if (issuer == address(0) || len == 0 || len > MAX_NAME_LENGTH) revert InvalidName();
        _grantRole(ISSUER_ROLE, issuer);
        _issuerNames[issuer] = name;
        emit IssuerAuthorized(issuer, name);
    }
}
