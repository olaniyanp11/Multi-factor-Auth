const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, "Name is required"],
    trim: true
  },
  profilePic: {
    type: String,
    default: '/images/user/default.jpeg'
  },
  email: {
    type: String,
    required: [true, "Email is required"],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/\S+@\S+\.\S+/, "Email is invalid"]
  },
  role: {
    type: String,
    enum: ['buyer', 'seller', 'admin'],
    default: 'buyer'
  },
  password: {
    type: String,
    required: [true, "Password is required"],
    minlength: 6
  },
isMfaEnabled: { type: Boolean, default: false },
mfaSecret: { type: String }

}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
