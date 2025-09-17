import { describe, it, expect, beforeEach } from "vitest";
import { uintCV } from "@stacks/transactions";

const ERR_NOT_OWNER = 100;
const ERR_INVALID_DURATION = 101;
const ERR_INVALID_PRICE = 102;
const ERR_INVALID_MILEAGE = 103;
const ERR_INVALID_DEPOSIT = 104;
const ERR_RENTAL_EXISTS = 105;
const ERR_RENTAL_NOT_FOUND = 106;
const ERR_INVALID_STATUS = 107;
const ERR_NOT_AUTHORIZED = 108;
const ERR_VEHICLE_NOT_AVAILABLE = 112;
const ERR_RENTAL_EXPIRED = 113;
const ERR_MAX_RENTALS_EXCEEDED = 116;
const ERR_INVALID_VEHICLE_ID = 117;
const ERR_INVALID_PENALTY = 120;

interface Rental {
  vehicleNftId: number;
  owner: string;
  renter: string;
  startTime: number;
  endTime: number;
  pricePerHour: number;
  mileageLimit: number;
  deposit: number;
  status: string;
  penalty: number;
}

interface RentalUpdate {
  updatedStatus: string;
  updateTime: number;
  updater: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class RentalAgreementMock {
  state: {
    rentalCounter: number;
    maxRentals: number;
    minDuration: number;
    maxDuration: number;
    penaltyRate: number;
    escrowContract: string;
    rentals: Map<number, Rental>;
    rentalUpdates: Map<number, RentalUpdate>;
    vehicleRentals: Map<number, number>;
  } = {
    rentalCounter: 0,
    maxRentals: 10000,
    minDuration: 3600,
    maxDuration: 2592000,
    penaltyRate: 10,
    escrowContract: "SP000000000000000000002Q6VF78",
    rentals: new Map(),
    rentalUpdates: new Map(),
    vehicleRentals: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  vehicleOwners: Map<number, string> = new Map([[1, "ST1TEST"]]);
  escrowDeposits: Map<number, number> = new Map();
  escrowReleases: Map<number, number> = new Map();
  escrowRefunds: Map<number, number> = new Map();

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      rentalCounter: 0,
      maxRentals: 10000,
      minDuration: 3600,
      maxDuration: 2592000,
      penaltyRate: 10,
      escrowContract: "SP000000000000000000002Q6VF78",
      rentals: new Map(),
      rentalUpdates: new Map(),
      vehicleRentals: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.vehicleOwners = new Map([[1, "ST1TEST"]]);
    this.escrowDeposits = new Map();
    this.escrowReleases = new Map();
    this.escrowRefunds = new Map();
  }

  getOwner(vehicleId: number): string | null {
    return this.vehicleOwners.get(vehicleId) || null;
  }

  depositFunds(rentalId: number, amount: number): Result<boolean> {
    this.escrowDeposits.set(rentalId, amount);
    return { ok: true, value: true };
  }

  releaseFunds(rentalId: number, amount: number): Result<boolean> {
    this.escrowReleases.set(rentalId, amount);
    return { ok: true, value: true };
  }

  refundDeposit(rentalId: number, amount: number): Result<boolean> {
    this.escrowRefunds.set(rentalId, amount);
    return { ok: true, value: true };
  }

  createRental(vehicleNftId: number, duration: number, pricePerHour: number, mileageLimit: number, deposit: number): Result<number> {
    if (this.state.rentalCounter >= this.state.maxRentals) return { ok: false, value: ERR_MAX_RENTALS_EXCEEDED };
    if (vehicleNftId <= 0) return { ok: false, value: ERR_INVALID_VEHICLE_ID };
    if (duration < this.state.minDuration || duration > this.state.maxDuration) return { ok: false, value: ERR_INVALID_DURATION };
    if (pricePerHour <= 0) return { ok: false, value: ERR_INVALID_PRICE };
    if (mileageLimit < 0) return { ok: false, value: ERR_INVALID_MILEAGE };
    if (deposit <= 0) return { ok: false, value: ERR_INVALID_DEPOSIT };
    const owner = this.getOwner(vehicleNftId);
    if (!owner || owner !== this.caller) return { ok: false, value: ERR_NOT_OWNER };
    if (this.state.vehicleRentals.has(vehicleNftId)) return { ok: false, value: ERR_VEHICLE_NOT_AVAILABLE };
    const rentalId = this.state.rentalCounter;
    const rental: Rental = { vehicleNftId, owner, renter: this.caller, startTime: this.blockHeight, endTime: this.blockHeight + duration, pricePerHour, mileageLimit, deposit, status: "pending", penalty: 0 };
    this.state.rentals.set(rentalId, rental);
    this.state.vehicleRentals.set(vehicleNftId, rentalId);
    this.state.rentalCounter++;
    this.depositFunds(rentalId, deposit);
    return { ok: true, value: rentalId };
  }

  acceptRental(rentalId: number): Result<boolean> {
    const rental = this.state.rentals.get(rentalId);
    if (!rental) return { ok: false, value: ERR_RENTAL_NOT_FOUND };
    if (rental.status !== "pending") return { ok: false, value: ERR_INVALID_STATUS };
    if (rental.renter !== this.caller) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (this.blockHeight >= rental.endTime) return { ok: false, value: ERR_RENTAL_EXPIRED };
    rental.status = "active";
    rental.startTime = this.blockHeight;
    this.state.rentals.set(rentalId, rental);
    this.state.rentalUpdates.set(rentalId, { updatedStatus: "active", updateTime: this.blockHeight, updater: this.caller });
    return { ok: true, value: true };
  }

  completeRental(rentalId: number, finalMileage: number): Result<boolean> {
    const rental = this.state.rentals.get(rentalId);
    if (!rental) return { ok: false, value: ERR_RENTAL_NOT_FOUND };
    if (rental.status !== "active") return { ok: false, value: ERR_INVALID_STATUS };
    if (this.caller !== rental.owner && this.caller !== rental.renter) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (this.blockHeight < rental.endTime) return { ok: false, value: ERR_RENTAL_EXPIRED };
    const duration = this.blockHeight - rental.startTime;
    const totalCost = rental.pricePerHour * Math.floor(duration / 3600);
    const mileageExcess = finalMileage > rental.mileageLimit ? finalMileage - rental.mileageLimit : 0;
    const penalty = mileageExcess * this.state.penaltyRate;
    rental.status = "completed";
    rental.penalty = penalty;
    this.state.rentals.set(rentalId, rental);
    this.state.rentalUpdates.set(rentalId, { updatedStatus: "completed", updateTime: this.blockHeight, updater: this.caller });
    this.state.vehicleRentals.delete(rental.vehicleNftId);
    this.releaseFunds(rentalId, totalCost + penalty);
    return { ok: true, value: true };
  }

  getRentalCount(): Result<number> {
    return { ok: true, value: this.state.rentalCounter };
  }

  checkRentalExistence(vehicleId: number): Result<boolean> {
    return { ok: true, value: this.state.vehicleRentals.has(vehicleId) };
  }

  setPenaltyRate(newRate: number): Result<boolean> {
    if (this.caller !== this.state.escrowContract) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newRate > 50) return { ok: false, value: ERR_INVALID_PENALTY };
    this.state.penaltyRate = newRate;
    return { ok: true, value: true };
  }
}

describe("RentalAgreement", () => {
  let contract: RentalAgreementMock;

  beforeEach(() => {
    contract = new RentalAgreementMock();
    contract.reset();
  });

  it("creates a rental successfully", () => {
    const result = contract.createRental(1, 7200, 10, 100, 500);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const rental = contract.state.rentals.get(0);
    expect(rental?.vehicleNftId).toBe(1);
    expect(rental?.pricePerHour).toBe(10);
    expect(rental?.deposit).toBe(500);
    expect(rental?.status).toBe("pending");
    expect(contract.escrowDeposits.get(0)).toBe(500);
  });

  it("rejects creation with invalid duration", () => {
    const result = contract.createRental(1, 1000, 10, 100, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DURATION);
  });

  it("rejects creation if not owner", () => {
    contract.caller = "ST2FAKE";
    const result = contract.createRental(1, 7200, 10, 100, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_OWNER);
  });

  it("accepts a rental successfully", () => {
    contract.createRental(1, 7200, 10, 100, 500);
    contract.caller = "ST1TEST";
    const result = contract.acceptRental(0);
    expect(result.ok).toBe(true);
    const rental = contract.state.rentals.get(0);
    expect(rental?.status).toBe("active");
  });

  it("rejects accept if not renter", () => {
    contract.createRental(1, 7200, 10, 100, 500);
    contract.caller = "ST3FAKE";
    const result = contract.acceptRental(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("completes a rental successfully", () => {
    contract.createRental(1, 7200, 10, 100, 500);
    contract.acceptRental(0);
    contract.blockHeight = 7200;
    const result = contract.completeRental(0, 90);
    expect(result.ok).toBe(true);
    const rental = contract.state.rentals.get(0);
    expect(rental?.status).toBe("completed");
    expect(rental?.penalty).toBe(0);
    expect(contract.escrowReleases.get(0)).toBe(20);
  });

  it("rejects complete if not expired", () => {
    contract.createRental(1, 7200, 10, 100, 500);
    contract.acceptRental(0);
    contract.blockHeight = 3600;
    const result = contract.completeRental(0, 90);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_RENTAL_EXPIRED);
  });

  it("sets penalty rate successfully", () => {
    contract.caller = "SP000000000000000000002Q6VF78";
    const result = contract.setPenaltyRate(15);
    expect(result.ok).toBe(true);
    expect(contract.state.penaltyRate).toBe(15);
  });

  it("rejects invalid penalty rate", () => {
    contract.caller = "SP000000000000000000002Q6VF78";
    const result = contract.setPenaltyRate(60);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PENALTY);
  });

  it("returns correct rental count", () => {
    contract.createRental(1, 7200, 10, 100, 500);
    const result = contract.getRentalCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(1);
  });

  it("checks rental existence correctly", () => {
    contract.createRental(1, 7200, 10, 100, 500);
    const result = contract.checkRentalExistence(1);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
  });

  it("parses uint parameters with Clarity types", () => {
    const vehicleId = uintCV(1);
    const duration = uintCV(7200);
    expect(vehicleId.value).toEqual(BigInt(1));
    expect(duration.value).toEqual(BigInt(7200));
  });
});