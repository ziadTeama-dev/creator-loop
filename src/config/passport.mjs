import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import argon2 from "argon2";
import { User } from "../model/user.mjs";

// Passport Local checks email/password only. We deliberately disable Passport
// sessions; a successful check is followed by our own short-lived JWT.
passport.use("local", new LocalStrategy(
    {
        usernameField: "email",
        passwordField: "password",
        session: false,
        passReqToCallback: false
    },
    async (email, password, done) => {
        try {
            const normalizedEmail = String(email || "").trim().toLowerCase();
            const user = await User.findOne({ email: normalizedEmail }).select("+passwordHash");

            // Keep the response identical for an unknown email and a wrong password.
            if (!user || !user.isActive) return done(null, false, { message: "Invalid email or password." });

            const passwordMatches = await argon2.verify(user.passwordHash, String(password || ""));
            if (!passwordMatches) return done(null, false, { message: "Invalid email or password." });

            return done(null, user);
        } catch (error) {
            return done(error);
        }
    }
));

export default passport;
